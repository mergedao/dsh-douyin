/**
 * dsh-douyin — client half (web).
 *
 * Two entries:
 *  1. `settings.section` — the capability catalog + live status page.
 *  2. `sidebar.footer.action` + `shell.overlay` — the actual workbench panel:
 *     概览 / 作品墙 / 收藏 / 文案 / 导出, all fed by the host `douyin` Remote
 *     namespace through the connection RPC carrier.
 *
 * The panel is the CLI's capability turned into an interface: every card, bar
 * and chip is a real row from the local library (or a live CLI status read),
 * never a mock. Login is the only interactive-ish step — the host inlines the
 * QR PNG as a data URL so it can be scanned inside the panel.
 *
 * Colors come exclusively from the host's `--dsw-alias-*` tokens, which flip
 * under body[data-ds-dark-theme]; covers use referrerPolicy="no-referrer" and
 * fall back to a token gradient when the CDN refuses the hotlink.
 */
window.__ModuleLoader__.load({
  id: 'dsh-douyin',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    const React = require('react');
    const h = React.createElement;

    /** Official Douyin app mark (128×128 PNG, transparent corners), inlined so the
     *  client never depends on a remote asset or a data fetch. */
    const DOUYIN_ICON = 'data:image/png;base64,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';

    /** Dictionary namespace owned by this plugin. */
    const NS = 'settings.douyin';

    const DICTS = {
      zh: {
        tab: '抖音工作台',
        title: '抖音工作台',
        intro: '官方 douyin-open-cli 的只读查询 + 本地内容库：登录、作品、收藏、文案、节奏体检、选题导出。',
        cli: 'CLI',
        auth: '登录',
        library: '内容库',
        cliReady: '可用',
        cliMissing: '未安装',
        loggedIn: '已登录',
        loggedOut: '未登录',
        loginHint: '点「登录」在面板里扫码',
        authError: '状态读取失败',
        scopesMissing: '缺 scope',
        libraryEmpty: '还没有数据',
        libraryReady: '已建库',
        videoCount: '作品',
        favoriteCount: '收藏',
        textCoverage: '文案覆盖率',
        lastSync: '最近同步',
        never: '从未',
        groupTransport: '通道层 · 官方 CLI',
        groupWorkbench: '工作台层 · 本地库',
        needNone: '随时可用',
        needAuth: '需登录',
        needLibrary: '需先建库',
        refresh: '刷新',
        sync: '同步',
        syncing: '同步中…',
        syncNow: '增量同步作品与收藏',
        syncResult: '同步完成',
        syncError: '同步失败',
        months: '月度节奏',
        loading: '加载中…',
        loadError: '加载失败',
        callFailed: '请求失败',
        connectionNotReady: '连接服务尚未就绪',
        unexpectedResponse: '响应异常',
        openId: '账号',
        expiresAt: '票据过期',
      },
      en: {
        tab: 'Douyin Workbench',
        title: 'Douyin Workbench',
        intro: 'Official douyin-open-cli read queries plus a local content library: login, videos, favorites, video text, cadence check, topic export.',
        cli: 'CLI',
        auth: 'Auth',
        library: 'Library',
        cliReady: 'ready',
        cliMissing: 'missing',
        loggedIn: 'logged in',
        loggedOut: 'not logged in',
        loginHint: 'Press Login to scan in the panel',
        authError: 'status error',
        scopesMissing: 'missing scopes',
        libraryEmpty: 'no data yet',
        libraryReady: 'ready',
        videoCount: 'videos',
        favoriteCount: 'favorites',
        textCoverage: 'text coverage',
        lastSync: 'last sync',
        never: 'never',
        groupTransport: 'Transport · official CLI',
        groupWorkbench: 'Workbench · local library',
        needNone: 'ready',
        needAuth: 'login required',
        needLibrary: 'sync first',
        refresh: 'Refresh',
        sync: 'Sync',
        syncing: 'Syncing…',
        syncNow: 'Incremental sync of videos & favorites',
        syncResult: 'Sync done',
        syncError: 'Sync failed',
        months: 'Monthly cadence',
        loading: 'Loading…',
        loadError: 'Load failed',
        callFailed: 'Request failed',
        connectionNotReady: 'Connection service is not ready',
        unexpectedResponse: 'Unexpected response',
        openId: 'account',
        expiresAt: 'token expires',
      },
    };

    const CSS = [
      /* ── settings page ───────────────────────────────────────────── */
      '.dy-page{max-width:720px;color:var(--dsw-alias-label-primary);flex-direction:column;gap:12px;display:flex;padding:4px 2px 24px;margin:0 auto}',
      '.dy-title{margin:0;font-size:18px;font-weight:600}',
      '.dy-intro{color:var(--dsw-alias-label-tertiary);margin:0;font-size:13px}',
      '.dy-strip{display:flex;gap:10px;flex-wrap:wrap}',
      '.dy-card{flex:1 1 180px;min-width:170px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;background:var(--dsw-alias-bg-layer-1)}',
      '.dy-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.dy-card-name{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary)}',
      '.dy-badge{font-size:11px;padding:1px 8px;border-radius:99px;border:1px solid var(--dsw-alias-border-l2)}',
      '.dy-badge-ok{color:var(--dsw-alias-label-primary)}',
      '.dy-badge-warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}',
      '.dy-badge-err{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}',
      '.dy-card-row{font-size:13px;display:flex;justify-content:space-between;gap:8px}',
      '.dy-card-row .k{color:var(--dsw-alias-label-tertiary)}',
      '.dy-card-row .v{font-variant-numeric:tabular-nums}',
      '.dy-group{display:flex;flex-direction:column;gap:6px}',
      '.dy-group-head{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary);margin:4px 0 0}',
      '.dy-cap{border-top:1px solid var(--dsw-alias-border-l1);padding:8px 2px;display:flex;gap:10px;align-items:baseline}',
      '.dy-cap-name{font-size:13px;font-weight:500;min-width:88px}',
      '.dy-cap-tool{font-size:11px;color:var(--dsw-alias-label-dimmed);font-family:var(--dsw-font-mono,ui-monospace,monospace);min-width:150px}',
      '.dy-cap-desc{font-size:13px;color:var(--dsw-alias-label-secondary);flex:1}',
      '.dy-cap-need{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.dy-bar-row{display:flex;align-items:center;gap:8px;font-size:12px}',
      '.dy-bar{height:6px;border-radius:3px;background:var(--dsw-alias-border-l1);overflow:hidden;flex:1}',
      '.dy-bar i{display:block;height:100%;background:var(--dsw-alias-brand-primary)}',
      '.dy-bar-label{min-width:52px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.dy-bar-count{min-width:28px;text-align:right;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}',
      '.dy-actions{display:flex;align-items:center;gap:10px;margin-top:2px}',
      '.dy-btn{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 14px;font-size:13px;cursor:pointer}',
      '.dy-btn:hover:enabled{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dy-btn:disabled{opacity:.55;cursor:default}',
      '.dy-btn-primary{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}',
      '.dy-btn-primary:hover:enabled{opacity:.9}',
      '.dy-msg{font-size:13px}',
      '.dy-msg-ok{color:var(--dsw-alias-state-success-primary)}',
      '.dy-msg-err{color:var(--dsw-alias-state-error-primary)}',
      '.dy-note{color:var(--dsw-alias-label-tertiary);font-size:12px;margin:0}',

      /* ── workbench panel (native DSH main panel, mirrors dsh-jobs) ── */
      '.dyx-root{position:relative;flex:1;min-width:0;min-height:0;height:100%;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;-webkit-font-smoothing:antialiased}',
      '@keyframes dyx-in{from{opacity:0}to{opacity:1}}',
      '.dyx-topbar{flex:none;height:44px;display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}',
      '.dyx-brand{display:inline-flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;letter-spacing:-.01em;flex:none;min-width:0}',
      '.dyx-logo{width:20px;height:20px;border-radius:6px;flex:none;display:block;object-fit:contain}',
      '.dyx-icon{flex:none;display:block}',
      '.dyx-spin{animation:dyx-spin .9s linear infinite}',
      '@keyframes dyx-spin{to{transform:rotate(360deg)}}',
      '.dyx-spacer{flex:1}',
      '.dyx-account{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;flex:none;cursor:pointer}',
      '.dyx-account:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}',
      '.dyx-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}',
      '.dyx-dot-on{background:var(--dsw-alias-state-success-primary)}',
      '.dyx-dot-off{background:var(--dsw-alias-state-warn-primary)}',
      '.dyx-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:30px;padding:0 12px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;font-size:12.5px;font-weight:500;white-space:nowrap;transition:background .12s,border-color .12s}',
      '.dyx-btn:hover:enabled{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2)}',
      '.dyx-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.dyx-btn-primary{background:var(--dsw-alias-brand-primary);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}',
      '.dyx-btn-primary:hover:enabled{background:var(--dsw-alias-brand-primary);border-color:transparent;filter:brightness(1.06)}',
      '.dyx-btn-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}',
      '.dyx-btn-ghost:hover:enabled{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.dyx-iconbtn{width:26px;height:26px;padding:0}',

      '.dyx-tabs{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:7px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}',
      '.dyx-tabbtn{display:inline-flex;align-items:center;justify-content:center;gap:5px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);height:28px;padding:0 11px;border-radius:6px;font:inherit;font-size:12px;line-height:1;font-weight:500;cursor:pointer;transition:background .12s,color .12s;white-space:nowrap}',
      '.dyx-tabbtn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.dyx-tabbtn-on{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 1px 2px rgba(0,0,0,.08)}',
      '.dyx-tabcount{font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;line-height:1}',
      '.dyx-avatar-btn{display:inline-flex;align-items:center;gap:2px;padding:3px 4px 3px 3px;border:1px solid transparent;border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;flex:none}',
      '.dyx-avatar-btn:hover{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}',
      '.dyx-avatar{width:26px;height:26px;border-radius:50%;object-fit:cover;display:inline-flex;align-items:center;justify-content:center;flex:none;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:600;line-height:1;overflow:hidden}',
      '.dyx-avatar-on{background:linear-gradient(135deg,#25f4ee,#fe2c55);color:#fff}',
      '.dyx-avatar-lg{width:34px;height:34px;font-size:14px}',
      '.dyx-menu{position:absolute;right:14px;top:50px;width:250px;z-index:30;padding:6px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);box-shadow:0 12px 32px rgba(0,0,0,.24);display:flex;flex-direction:column;gap:1px}',
      '.dyx-menu-head{display:flex;align-items:center;gap:10px;padding:8px 8px 10px}',
      '.dyx-menu-id{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.dyx-menu-id b{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-menu-id span{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-menu-sep{height:1px;background:var(--dsw-alias-border-l1);margin:4px 6px}',
      '.dyx-menu-item{display:flex;align-items:center;gap:9px;width:100%;padding:7px 8px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;text-align:left;cursor:pointer}',
      '.dyx-menu-item:hover:enabled{background:var(--dsw-alias-bg-layer-2)}',
      '.dyx-menu-item:disabled{opacity:.5;cursor:not-allowed}',
      '.dyx-menu-item em{margin-left:auto;font-style:normal;font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.dyx-switch{width:26px;height:15px;border-radius:99px;background:var(--dsw-alias-bg-layer-3,var(--dsw-alias-border-l2));position:relative;flex:none;transition:background .15s}',
      '.dyx-switch::after{content:"";position:absolute;left:2px;top:2px;width:11px;height:11px;border-radius:50%;background:#fff;transition:transform .15s}',
      '.dyx-switch-on{background:var(--dsw-alias-brand-primary)}',
      '.dyx-switch-on::after{transform:translateX(11px)}',
      '.dyx-main{flex:1;min-height:0;overflow:auto;padding:16px 20px 28px;min-width:0}',
      '.dyx-h{font-size:15px;font-weight:600;margin:0 0 4px}',
      '.dyx-sub{font-size:12px;color:var(--dsw-alias-label-tertiary);margin:0 0 14px}',
      '.dyx-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:18px}',
      '.dyx-tile{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px 14px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:4px}',
      '.dyx-tile-k{font-size:11px;color:var(--dsw-alias-label-tertiary);letter-spacing:.04em}',
      '.dyx-tile-v{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.2}',
      '.dyx-tile-s{font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.dyx-sec{margin:0 0 10px;display:flex;align-items:baseline;gap:8px}',
      '.dyx-sec h3{font-size:13px;font-weight:600;margin:0}',
      '.dyx-sec span{font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.dyx-chart{display:flex;align-items:flex-end;gap:8px;height:132px;padding:6px 2px 22px;border-bottom:1px solid var(--dsw-alias-border-l1);margin-bottom:14px;background:linear-gradient(to top,color-mix(in srgb,var(--dsw-alias-border-l1) 55%,transparent) 0 1px,transparent 1px 50%,color-mix(in srgb,var(--dsw-alias-border-l1) 55%,transparent) 50% calc(50% + 1px),transparent calc(50% + 1px))}',
      '.dyx-col{flex:1;min-width:10px;max-width:40px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;height:100%;position:relative;border-radius:4px}',
      '.dyx-col:hover{background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 70%,transparent)}',
      '.dyx-col i{width:100%;border-radius:3px 3px 0 0;background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 92%,#fe2c55),color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,#fe2c55));min-height:2px;transition:opacity .15s}',
      '.dyx-col:not(.on) i{background:color-mix(in srgb,var(--dsw-alias-label-dimmed) 45%,transparent);opacity:.5}',
      '.dyx-col b{font-size:10px;line-height:1;color:var(--dsw-alias-label-tertiary);font-weight:500;font-variant-numeric:tabular-nums}',
      '.dyx-col.on b{color:var(--dsw-alias-label-secondary)}',
      '.dyx-col em{position:absolute;bottom:-18px;font-style:normal;font-size:10px;line-height:1;color:var(--dsw-alias-label-dimmed);white-space:nowrap}',
      '.dyx-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:18px}',
      '.dyx-chip{font-size:12px;padding:3px 10px;border-radius:99px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary)}',
      '.dyx-chip b{color:var(--dsw-alias-label-primary);font-weight:600;margin-left:4px}',
      '.dyx-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px}',
      '.dyx-input{height:30px;min-width:220px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:0 10px;font-size:13px;outline:none}',
      '.dyx-porter-deps{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 12px}',
      '.dyx-dep{display:inline-flex;align-items:center;gap:4px;font-size:11px;padding:2px 8px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.dyx-dep.ok{color:var(--dsw-alias-label-secondary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent)}',
      '.dyx-porter-form{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
      '.dyx-porter-input{flex:1;min-width:240px;height:34px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:0 10px;font-size:13px;outline:none}',
      '.dyx-porter-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.dyx-porter-meta{display:flex;gap:12px;align-items:center;margin-top:12px;padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.dyx-porter-meta img{width:96px;height:54px;object-fit:cover;border-radius:6px;flex:none;background:var(--dsw-alias-bg-layer-2)}',
      '.dyx-porter-metainfo{flex:1;min-width:0}',
      '.dyx-porter-metatitle{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-porter-metasub{font-size:11px;color:var(--dsw-alias-label-tertiary);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-pill{display:inline-block;padding:0 6px;margin-right:6px;border-radius:99px;font-size:10px;line-height:16px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary)}',
      '.dyx-pill.ok{color:var(--dsw-alias-label-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent)}',
      '.dyx-pill.bad{color:#f2555a;border-color:color-mix(in srgb,#f2555a 45%,transparent)}',
      '.dyx-row-actions{display:flex;gap:6px;align-items:center;flex:none}',
      '.dyx-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.dyx-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}',
      '.dyx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:12px}',
      '.dyx-card{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);cursor:pointer;display:flex;flex-direction:column;transition:border-color .12s,transform .12s}',
      '.dyx-card:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-1px)}',
      '.dyx-cover{aspect-ratio:3/4;background:linear-gradient(135deg,color-mix(in srgb,#25f4ee 18%,var(--dsw-alias-bg-layer-2)),color-mix(in srgb,#fe2c55 18%,var(--dsw-alias-bg-layer-2)));position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);font-size:24px}',
      '.dyx-cover img{width:100%;height:100%;object-fit:cover;display:block}',
      '.dyx-cover-tag{position:absolute;left:6px;top:6px;font-size:10px;padding:2px 6px;border-radius:6px;background:rgba(0,0,0,.55);color:#fff}',
      '.dyx-card-body{padding:8px 10px 10px;display:flex;flex-direction:column;gap:5px;min-height:0}',
      '.dyx-card-title{font-size:12.5px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.dyx-card-meta{font-size:11px;color:var(--dsw-alias-label-tertiary);display:flex;justify-content:space-between;gap:6px}',
      '.dyx-list{display:flex;flex-direction:column;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dyx-row{display:flex;gap:12px;padding:10px 4px;border-bottom:1px solid var(--dsw-alias-border-l1);cursor:pointer;align-items:flex-start}',
      '.dyx-row:hover{background:var(--dsw-alias-bg-layer-1)}',
      '.dyx-row-idx{font-size:11px;color:var(--dsw-alias-label-dimmed);width:26px;flex:none;font-variant-numeric:tabular-nums;padding-top:2px}',
      '.dyx-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}',
      '.dyx-row-title{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-row-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-row-side{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;padding-top:2px}',
      '.dyx-empty{border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;padding:36px 20px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px;display:flex;flex-direction:column;align-items:center;gap:10px}',
      '.dyx-empty b{color:var(--dsw-alias-label-primary);font-size:14px}',
      '.dyx-more{display:flex;justify-content:center;margin:16px 0 0}',
      '.dyx-detail{position:absolute;right:0;top:0;bottom:0;width:min(520px,72%);background:var(--dsw-alias-bg-layer-1);border-left:1px solid var(--dsw-alias-border-l2);z-index:4;display:flex;flex-direction:column;box-shadow:-12px 0 32px rgba(0,0,0,.12)}',
      '.dyx-detail-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}',
      '.dyx-detail-title{font-size:13px;font-weight:600;margin-right:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dyx-detail-body{flex:1;overflow:auto;padding:14px 16px 28px;display:flex;flex-direction:column;gap:12px}',
      '.dyx-detail-cover{width:100%;max-height:280px;object-fit:cover;border-radius:10px;border:1px solid var(--dsw-alias-border-l1)}',
      '.dyx-kv{display:flex;gap:10px;font-size:12px}',
      '.dyx-kv .k{color:var(--dsw-alias-label-tertiary);width:64px;flex:none}',
      '.dyx-kv .v{flex:1;word-break:break-all;font-family:var(--dsw-font-mono,ui-monospace,monospace)}',
      '.dyx-text{white-space:pre-wrap;line-height:1.75;font-size:13.5px;background:var(--dsw-alias-bg-layer-2);border-radius:10px;padding:12px 14px}',
      '.dyx-toast{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:8px 14px;font-size:13px;z-index:6;box-shadow:0 8px 24px rgba(0,0,0,.18);max-width:min(560px,80%)}',
      '.dyx-toast-err{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}',
      '.dyx-modal-mask{position:absolute;inset:0;background:rgba(0,0,0,.42);z-index:5;display:flex;align-items:center;justify-content:center}',
      '.dyx-modal{width:min(380px,86%);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:18px 18px 16px;display:flex;flex-direction:column;gap:12px;align-items:center}',
      '.dyx-modal h3{margin:0;font-size:15px}',
      '.dyx-qr{width:230px;height:230px;border-radius:10px;background:#fff;padding:8px;display:flex;align-items:center;justify-content:center;color:#666;font-size:12px;text-align:center}',
      '.dyx-qr img{width:100%;height:100%;object-fit:contain}',
      '.dyx-modal-note{font-size:12px;color:var(--dsw-alias-label-tertiary);text-align:center;line-height:1.6}',
      '.dyx-seg{display:inline-flex;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden}',
      '.dyx-seg button{border:none;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;padding:6px 14px;cursor:pointer}',
      '.dyx-seg button.on{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground)}',
      '.dyx-export-result{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:10px 12px;font-size:12px;display:flex;flex-direction:column;gap:6px;background:var(--dsw-alias-bg-layer-1);word-break:break-all}',
      '.dyx-footbtn{display:flex;align-items:center;gap:8px;border:none;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:13px;padding:6px 8px;border-radius:8px}',
      '.dyx-footbtn:hover{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}',
    ].join('\n');

    const cssTag = 'dsh-douyin/styles';
    if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css=' + JSON.stringify(cssTag) + ']') === null) {
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-douyin';
      tag.dataset.pluginCss = cssTag;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    /** Fallback dictionary lookup without the host locale service. */
    const ZH_DICT = DICTS.zh;
    const FALLBACK_T = (key) => ZH_DICT[key] ?? key;
    /** Same function instance every call, so `useCallback([t])` stays stable. */
    const fallbackT = () => FALLBACK_T;

    let connectionSvc = null;

    /**
     * Invoke one host `douyin/<method>` Remote endpoint. Returns the business
     * value; throws on transport/gateway failure (business `{ error }` shapes
     * stay return values).
     */
    const douyinCall = async (t, method, request) => {
      if (connectionSvc === null) throw new Error(t('connectionNotReady'));
      const envelope = await connectionSvc.rpc.call('/api', 'douyin/' + method, {
        args: { request: request === undefined ? null : request },
      });
      if (envelope !== null && typeof envelope === 'object' && envelope.ok === false) {
        const message = envelope.error && envelope.error.message ? envelope.error.message : t('callFailed');
        throw new Error(message);
      }
      if (envelope !== null && typeof envelope === 'object' && envelope.ok === true) return envelope.value;
      throw new Error(t('unexpectedResponse'));
    };

    const fmtTime = (ms) => {
      if (!ms) return null;
      const d = new Date(ms);
      return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    };

    const fmtDay = (ms) => {
      if (!ms) return '';
      const d = new Date(ms);
      const p = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    };

    /** Reject instead of leaving a spinner forever when the wire stalls. */
    const withTimeout = (promise, ms, message) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
    });

    const fmtBytes = (n) => (n > 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB');

    const badgeClass = (tone) => (tone === 'ok' ? 'dy-badge dy-badge-ok' : tone === 'warn' ? 'dy-badge dy-badge-warn' : 'dy-badge dy-badge-err');

    const errText = (err) => String(err && err.message ? err.message : err);

    const copyText = (text) => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
        return Promise.reject(new Error('clipboard unavailable'));
      } catch (err) { return Promise.reject(err); }
    };

    /* ══════════════════════════════════════════════════════════════════
     * 1. Settings page — capability catalog + live status
     * ══════════════════════════════════════════════════════════════════ */

    const StatusCard = ({ name, lines }) =>
      h('div', { className: 'dy-card' },
        h('div', { className: 'dy-card-head' },
          h('span', { className: 'dy-card-name' }, name),
          lines.badge ? h('span', { className: badgeClass(lines.badgeTone) }, lines.badge) : null),
        lines.rows.map((row, i) =>
          h('div', { className: 'dy-card-row', key: i },
            h('span', { className: 'k' }, row.k),
            h('span', { className: 'v' }, row.v))));

    const CapabilityRow = ({ item, flags, t }) => {
      let need = t('needNone');
      if (item.needs === 'auth' && !flags.loggedIn) need = t('needAuth');
      if (item.needs === 'library' && !flags.libraryReady) need = t('needLibrary');
      return h('div', { className: 'dy-cap' },
        h('span', { className: 'dy-cap-name' }, item.name),
        h('span', { className: 'dy-cap-tool' }, item.tool),
        h('span', { className: 'dy-cap-desc' }, item.desc),
        h('span', { className: 'dy-cap-need' }, need));
    };

    function SettingsPage(props) {
      const t = React.useMemo(() => (typeof props.t === 'function' ? props.t : fallbackT()), [props.t]);
      const [loading, setLoading] = React.useState(true);
      const [loadError, setLoadError] = React.useState('');
      const [status, setStatus] = React.useState(null);
      const [caps, setCaps] = React.useState(null);
      const [syncing, setSyncing] = React.useState(false);
      const [syncMsg, setSyncMsg] = React.useState(null);

      const load = React.useCallback(async () => {
        setLoading(true);
        setLoadError('');
        try {
          const [s, c] = await Promise.all([douyinCall(t, 'status'), douyinCall(t, 'capabilities')]);
          setStatus(s);
          setCaps(c);
        } catch (err) {
          setLoadError(errText(err));
        } finally {
          setLoading(false);
        }
      }, [t]);

      React.useEffect(() => { load(); }, [load]);

      const onSync = React.useCallback(async () => {
        setSyncing(true);
        setSyncMsg(null);
        try {
          const result = await douyinCall(t, 'syncNow', { scope: 'all', maxPages: 20 });
          if (result && result.error) {
            setSyncMsg({ ok: false, text: t('syncError') + ' · ' + (result.error.message || result.error.code || '') });
          } else {
            const v = result.videos ? (result.videos.added + result.videos.updated) : 0;
            const f = result.favorites ? (result.favorites.added + result.favorites.updated) : 0;
            setSyncMsg({ ok: true, text: t('syncResult') + '：作品 ' + v + ' / 收藏 ' + f });
          }
        } catch (err) {
          setSyncMsg({ ok: false, text: t('syncError') + ' · ' + errText(err) });
        } finally {
          setSyncing(false);
          load();
        }
      }, [t, load]);

      if (loading) return h('div', { className: 'dy-page' }, h('p', { className: 'dy-intro' }, t('loading')));
      if (loadError) return h('div', { className: 'dy-page' },
        h('h2', { className: 'dy-title' }, t('title')),
        h('p', { className: 'dy-msg dy-msg-err' }, t('loadError') + ' · ' + loadError),
        h('div', { className: 'dy-actions' }, h('button', { className: 'dy-btn', onClick: load }, t('refresh'))));

      const s = status || {};
      const auth = s.auth || {};
      const lib = s.library || {};
      const libReady = lib && lib.videoCount !== undefined && (lib.videoCount > 0 || lib.favoriteCount > 0);

      return h('div', { className: 'dy-page' },
        h('h2', { className: 'dy-title' }, t('title')),
        h('p', { className: 'dy-intro' }, t('intro')),
        h('div', { className: 'dy-strip' },
          h(StatusCard, { name: t('cli'), lines: {
            badge: s.cli && s.cli.available ? t('cliReady') : t('cliMissing'),
            badgeTone: s.cli && s.cli.available ? 'ok' : 'err',
            rows: [
              { k: 'douyin-open-cli', v: s.cli && s.cli.available ? '✓' : '✗' },
              { k: 'libraryDir', v: lib.dir ? String(lib.dir).replace(/^.*\/([^/]+)$/, '~/…/$1') : '—' },
            ],
          } }),
          h(StatusCard, { name: t('auth'), lines: {
            badge: auth.loggedIn ? t('loggedIn') : (auth.error ? t('authError') : t('loggedOut')),
            badgeTone: auth.loggedIn ? 'ok' : (auth.error ? 'err' : 'warn'),
            rows: auth.loggedIn
              ? [
                  { k: t('openId'), v: auth.openId ? String(auth.openId).slice(0, 12) + '…' : '—' },
                  { k: t('expiresAt'), v: fmtTime(auth.expiresAt) || '—' },
                  { k: t('scopesMissing'), v: String((auth.missingScopes || []).length) },
                ]
              : [{ k: t('loginHint'), v: '→' }],
          } }),
          h(StatusCard, { name: t('library'), lines: {
            badge: libReady ? t('libraryReady') : (lib.error ? t('loadError') : t('libraryEmpty')),
            badgeTone: lib.error ? 'err' : (libReady ? 'ok' : 'warn'),
            rows: [
              { k: t('videoCount'), v: lib.videoCount ?? '—' },
              { k: t('favoriteCount'), v: lib.favoriteCount ?? '—' },
              { k: t('textCoverage'), v: lib.textCoverage ? Math.round(lib.textCoverage.rate * 100) + '%' : '—' },
              { k: t('lastSync'), v: fmtTime(lib.lastVideoSyncAt) || t('never') },
            ],
          } })),
        h('div', { className: 'dy-group' },
          h('p', { className: 'dy-group-head' }, t('groupTransport')),
          ((caps && caps.items) || []).filter((i) => i.group === 'transport').map((item) =>
            h(CapabilityRow, { item, flags: { loggedIn: Boolean(auth.loggedIn), libraryReady: libReady }, t, key: item.id })),
          h('p', { className: 'dy-group-head' }, t('groupWorkbench')),
          ((caps && caps.items) || []).filter((i) => i.group === 'workbench').map((item) =>
            h(CapabilityRow, { item, flags: { loggedIn: Boolean(auth.loggedIn), libraryReady: libReady }, t, key: item.id })),
          h('p', { className: 'dy-group-head' }, '搬运与成片'),
          ((caps && caps.items) || []).filter((i) => i.group === 'porter').map((item) =>
            h(CapabilityRow, { item, flags: { loggedIn: Boolean(auth.loggedIn), libraryReady: libReady }, t, key: item.id })),
          h('p', { className: 'dy-note' }, '发布作品、改头像/简介、播放点赞数据：CLI 1.0.12 未提供，需在开放平台申请 video.create.bind 后自行接入；当前成片在创作服务平台手动发布。')),
        h('div', { className: 'dy-actions' },
          h('button', { className: 'dy-btn', onClick: load, disabled: syncing }, t('refresh')),
          h('button', { className: 'dy-btn dy-btn-primary', onClick: onSync, disabled: syncing || !(s.cli && s.cli.available) },
            syncing ? t('syncing') : t('sync')),
          syncMsg ? h('span', { className: syncMsg.ok ? 'dy-msg dy-msg-ok' : 'dy-msg dy-msg-err' }, syncMsg.text) : null),
        h('p', { className: 'dy-note' }, t('syncNow')));
    }

    /* ══════════════════════════════════════════════════════════════════
     * 2. Workbench overlay — 概览 / 作品 / 收藏 / 文案 / 导出
     * ══════════════════════════════════════════════════════════════════ */

    const panelState = { open: false, listeners: new Set() };
    const setPanelOpen = (v) => {
      if (panelState.open === v) return;
      panelState.open = v;
      for (const fn of panelState.listeners) fn();
    };
    /** Key of the host `main` slot entry; also the id used by the sidebar rail. */
    const PANEL_KEY = 'douyin-workbench';
    /** Remembers the active tab and whether the panel was open (same habit as dsh-jobs). */
    const TAB_STORAGE_KEY = 'dsh-douyin.tab.v1';
    const PANEL_STORAGE_KEY = 'dsh-douyin.panel-selected.v1';
    const AUTO_SYNC_KEY = 'dsh-douyin.autosync.v1';
    const AUTO_SYNC_MS = 10 * 60 * 1000;
    /** Host layout service, resolved in apply() — opens/closes the main panel. */
    let layoutSvc = null;
    /** Host workspace service — hands an intent over to a chat session. */
    let uiSvc = null;
    /** Client-side event bus (ctx.remote), so host writes can refresh the panel. */
    let eventSvc = null;

    /** Refresh hook for `douyin/changed`, emitted by the host after every write. */
    const subscribeChange = (cb) => {
      const svc = eventSvc;
      if (svc === null || typeof svc.$on !== 'function') return () => {};
      const off = svc.$on('douyin/changed', (payload) => cb(payload));
      return typeof off === 'function' ? off : () => {};
    };

    /**
     * Panel → conversation hand-off. Every action here is also exposed as an
     * agent tool, so the chat can keep editing on the same local library.
     */
    const openChat = (prompt) => {
      const svc = uiSvc;
      if (svc === null || typeof svc.startSession !== 'function') return false;
      try {
        svc.startSession(undefined, { prompt, whenDraftExists: 'append' });
        return true;
      } catch (err) {
        return false;
      }
    };

    const openWorkbench = () => {
      if (layoutSvc !== null && typeof layoutSvc.selectPanel === 'function') {
        try { layoutSvc.selectPanel(PANEL_KEY); return; } catch (err) { /* fall back below */ }
      }
      setPanelOpen(true);
    };
    const closeWorkbench = () => {
      if (layoutSvc !== null && typeof layoutSvc.selectPanel === 'function') {
        try { layoutSvc.selectPanel(null); return; } catch (err) { /* fall back below */ }
      }
      setPanelOpen(false);
    };

    /** Lucide-style stroke icons (ISC/MIT), inlined so every glyph is crisp and theme-aware. */
    const ICONS = {
      play: '<path d="M6 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 6 4.5Z" fill="currentColor" stroke="none"/>',
      overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
      video: '<rect x="2" y="5" width="14" height="14" rx="2.5"/><path d="m16 10 5.2-3a.6.6 0 0 1 .8.5v9a.6.6 0 0 1-.8.5L16 14"/>',
      heart: '<path d="M19 14.5c1.5-1.5 3-3.3 3-5.6A5.4 5.4 0 0 0 16.5 3.5c-1.8 0-3.1.6-4.5 2.1-1.4-1.5-2.7-2.1-4.5-2.1A5.4 5.4 0 0 0 2 8.9c0 2.3 1.5 4.1 3 5.6l7 6.9Z"/>',
      text: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8Z"/><path d="M14 2.5V8h5.5"/><path d="M15.5 13H8.5"/><path d="M15.5 17H8.5"/><path d="M11 9H8.5"/>',
      export: '<path d="M21 15.5v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M12 15V3"/>',
      refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 3.5V9H15"/>',
      login: '<path d="M14 3h3.5A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5H14"/><path d="m9.5 16 4.5-4-4.5-4"/><path d="M14 12H3.5"/>',
      logout: '<path d="M9.5 3H6a2.5 2.5 0 0 0-2.5 2.5v13A2.5 2.5 0 0 0 6 21h3.5"/><path d="m16 8 4 4-4 4"/><path d="M20 12H9.5"/>',
      user: '<path d="M19.5 21v-1.8a4 4 0 0 0-4-4h-7a4 4 0 0 0-4 4V21"/><circle cx="12" cy="7.5" r="4"/>',
      chat: '<path d="M20.5 14.5a2.5 2.5 0 0 1-2.5 2.5H8l-4.5 4V5A2.5 2.5 0 0 1 6 2.5h12a2.5 2.5 0 0 1 2.5 2.5Z"/><path d="M8.5 9h7"/><path d="M8.5 13h4.5"/>',
      sparkles: '<path d="m12 3 1.9 5.1a3 3 0 0 0 1.8 1.8L21 12l-5.3 2.1a3 3 0 0 0-1.8 1.8L12 21l-1.9-5.1a3 3 0 0 0-1.8-1.8L3 12l5.3-2.1a3 3 0 0 0 1.8-1.8Z"/>',
      search: '<circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.2-4.2"/>',
      close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
      download: '<path d="M21 15.5v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M12 15V3"/>',
      loader: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
      check: '<path d="M20 6 9 17l-5-5"/>',
      chevron: '<path d="m6 9 6 6 6-6"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 1.8"/>',
      copy: '<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5.5 15H4.8A2.3 2.3 0 0 1 2.5 12.7V5.3A2.3 2.3 0 0 1 4.8 3h7.4a2.3 2.3 0 0 1 2.3 2.3v.7"/>',
      transfer: '<path d="M4 7.5h13"/><path d="m14 4 3.5 3.5L14 11"/><path d="M20 16.5H7"/><path d="m10 13-3.5 3.5L10 20"/>',
    };

    /** One stroke icon; colour follows `currentColor` so tokens keep working. */
    const Icon = (name, size, extra) =>
      h('svg', {
        width: size === undefined ? 16 : size,
        height: size === undefined ? 16 : size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        className: 'dyx-icon' + (name === 'loader' ? ' dyx-spin' : '') + (extra ? ' ' + extra : ''),
        dangerouslySetInnerHTML: { __html: ICONS[name] || '' },
      });

    /** Brand mark: the official Douyin app icon, no extra CLI wording next to it. */
    const BrandMark = ({ size }) => {
      const px = size === undefined ? 20 : size;
      return h('img', {
        className: 'dyx-logo', src: DOUYIN_ICON, alt: '抖音', width: px, height: px,
        draggable: 'false', style: { width: px, height: px },
      });
    };

    const NAV = [
      { id: 'overview', label: '概览', icon: 'overview' },
      { id: 'videos', label: '作品墙', icon: 'video' },
      { id: 'favorites', label: '收藏', icon: 'heart' },
      { id: 'text', label: '文案', icon: 'text' },
      { id: 'export', label: '导出', icon: 'export' },
      { id: 'porter', label: '搬运', icon: 'transfer' },
    ];

    const StatTile = ({ k, v, s }) =>
      h('div', { className: 'dyx-tile' },
        h('span', { className: 'dyx-tile-k' }, k),
        h('span', { className: 'dyx-tile-v' }, v),
        s ? h('span', { className: 'dyx-tile-s' }, s) : null);

    const EmptyState = ({ title, hint, action }) =>
      h('div', { className: 'dyx-empty' },
        h('b', null, title),
        h('span', null, hint),
        action || null);

    const Cover = ({ src, alt }) => {
      const [broken, setBroken] = React.useState(false);
      if (!src || broken) return h('div', { className: 'dyx-cover' }, h('span', null, '抖'));
      return h('div', { className: 'dyx-cover' },
        h('img', {
          src,
          alt: alt || '',
          loading: 'lazy',
          referrerPolicy: 'no-referrer',
          onError: () => setBroken(true),
        }));
    };

    /** Last n calendar months as `YYYY-MM`, oldest first — keeps empty months on the axis. */
    const lastMonths = (n) => {
      const now = new Date();
      const out = [];
      for (let i = n - 1; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        out.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
      }
      return out;
    };

    const VideoCard = ({ row, onOpen }) =>
      h('div', { className: 'dyx-card', onClick: () => onOpen(row), title: row.title || '' },
        h(Cover, { src: row.cover, alt: row.title }),
        h('div', { className: 'dyx-card-body' },
          h('div', { className: 'dyx-card-title' }, row.title || '（无标题）'),
          h('div', { className: 'dyx-card-meta' },
            h('span', null, fmtDay(row.createTime)),
            h('span', null, row.highQualityText ? '文案 ✓' : '缺文案'))));

    /** Overview: counters + monthly cadence + keyword/topic chips. */
    const OverviewTab = ({ stats, status, onSync, syncing, onLogin, onGo, onChat }) => {
      if (!stats) return h('div', { className: 'dyx-empty' }, '正在读取内容库…');
      const counts = new Map((stats.months || []).map((m) => [m.month, m.count]));
      const months = lastMonths(12).map((month) => ({ month, count: counts.get(month) || 0 }));
      const maxMonth = Math.max(1, ...months.map((m) => m.count));
      const span = stats.span || {};
      const coverage = stats.textCoverage || {};
      const hasData = stats.videoCount > 0 || stats.favoriteCount > 0;
      return h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } },
          h('h2', { className: 'dyx-h', style: { margin: 0 } }, '概览'),
          onChat
            ? h('button', { className: 'dyx-btn dyx-btn-ghost', style: { marginLeft: 'auto' }, onClick: onChat },
                Icon('chat', 14), '让 Agent 出选题')
            : null),
        h('p', { className: 'dyx-sub' }, '内容面与节奏面——CLI 不提供播放/点赞/完播，这里不做效果指标。'),
        h('div', { className: 'dyx-tiles' },
          h(StatTile, { k: '作品', v: String(stats.videoCount ?? 0), s: span.days ? '跨度 ' + span.days + ' 天' : null }),
          h(StatTile, { k: '收藏', v: String(stats.favoriteCount ?? 0) }),
          h(StatTile, { k: '文案覆盖率', v: Math.round((coverage.rate || 0) * 100) + '%', s: (coverage.withText || 0) + ' / ' + (stats.videoCount || 0) }),
          h(StatTile, { k: '最长空档', v: (span.longestGapDays || 0) + ' 天', s: '发布节奏' })),
        months.length
          ? h('div', null,
              h('div', { className: 'dyx-sec' }, h('h3', null, '月度节奏'),
                h('span', null, '近 12 个月 · ' + months.reduce((sum, m) => sum + m.count, 0) + ' 条')),
              h('div', { className: 'dyx-chart' }, months.map((m, i) =>
                h('div', { className: 'dyx-col' + (m.count ? ' on' : ''), key: m.month, title: m.month + ' · ' + m.count + ' 条' },
                  h('b', null, m.count ? String(m.count) : '·'),
                  h('i', { style: { height: m.count ? Math.max(4, Math.round((m.count / maxMonth) * 100)) + '%' : '2px' } }),
                  h('em', null, i === months.length - 1 ? '本月' : Number(m.month.slice(5)) + '月')))))
          : null,
        (stats.topKeywords || []).length
          ? h('div', null,
              h('div', { className: 'dyx-sec' }, h('h3', null, '高频词'), h('span', null, '标题 + 文案')),
              h('div', { className: 'dyx-chips' }, stats.topKeywords.map((k) =>
                h('span', { className: 'dyx-chip', key: k.word }, k.word, h('b', null, String(k.count))))))
          : null,
        (stats.topTags || []).length
          ? h('div', null,
              h('div', { className: 'dyx-sec' }, h('h3', null, '话题标签')),
              h('div', { className: 'dyx-chips' }, stats.topTags.map((k) =>
                h('span', { className: 'dyx-chip', key: k.tag }, '#' + k.tag, h('b', null, String(k.count))))))
          : null,
        !hasData
          ? h(EmptyState, {
              title: '内容库还是空的',
              hint: status && status.auth && !status.auth.loggedIn
                ? '先登录抖音，再点上方「同步」。'
                : '点上方「同步」，把作品和收藏翻页拉进本地库。',
              action: h('div', { style: { display: 'flex', gap: 8 } },
                status && status.auth && !status.auth.loggedIn
                  ? h('button', { className: 'dyx-btn dyx-btn-primary', onClick: onLogin }, '登录抖音')
                  : null,
                h('button', { className: 'dyx-btn', onClick: onSync, disabled: syncing }, syncing ? '同步中…' : '立即同步')),
            })
          : h('div', { className: 'dyx-footbtn', style: { padding: 0, marginTop: 4 } },
              h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } },
                '最近同步：' + (fmtTime(stats.synced && stats.synced.lastVideoSyncAt) || '从未'))));
    };

    /** Video wall with search, text filter and pagination. */
    const VideosTab = ({ kind, onOpen, onNeedLogin, loggedIn, onChat }) => {
      const [keyword, setKeyword] = React.useState('');
      const [onlyText, setOnlyText] = React.useState(false);
      const [order, setOrder] = React.useState('desc');
      const [rows, setRows] = React.useState([]);
      const [total, setTotal] = React.useState(0);
      const [loading, setLoading] = React.useState(false);
      const [error, setError] = React.useState('');
      const t = fallbackT();
      const pageSize = kind === 'videos' ? 24 : 40;

      const fetchPage = React.useCallback(async (offset, append) => {
        setLoading(true);
        setError('');
        try {
          const res = await douyinCall(t, 'list', { kind, keyword, onlyWithText: onlyText, order, offset, limit: pageSize });
          setTotal(res.total || 0);
          setRows((prev) => (append ? prev.concat(res.rows || []) : (res.rows || [])));
        } catch (err) {
          setError(errText(err));
        } finally {
          setLoading(false);
        }
      }, [kind, keyword, onlyText, order]);

      React.useEffect(() => {
        const timer = setTimeout(() => { fetchPage(0, false); }, 180);
        return () => clearTimeout(timer);
      }, [fetchPage]);

      const hasMore = rows.length < total;

      return h('div', null,
        h('h2', { className: 'dyx-h' }, kind === 'videos' ? '作品墙' : '收藏'),
        h('p', { className: 'dyx-sub' }, kind === 'videos' ? '本地库里的发布作品，点卡片看标题与文案。' : '你收藏的作品，按收藏时间排序。'),
        h('div', { className: 'dyx-toolbar' },
          h('input', {
            className: 'dyx-input',
            placeholder: kind === 'videos' ? '搜标题 / 文案' : '搜标题 / 作者',
            value: keyword,
            onChange: (e) => setKeyword(e.target.value),
          }),
          kind === 'videos'
            ? h('label', { className: 'dyx-check' },
                h('input', { type: 'checkbox', checked: onlyText, onChange: (e) => setOnlyText(e.target.checked) }),
                '只看有文案')
            : null,
          h('div', { className: 'dyx-seg' },
            h('button', { className: order === 'desc' ? 'on' : '', onClick: () => setOrder('desc') }, '最新在前'),
            h('button', { className: order === 'asc' ? 'on' : '', onClick: () => setOrder('asc') }, '最早在前')),
          h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', marginLeft: 'auto' } },
            loading ? '读取中…' : total + ' 条'),
          h('button', { className: 'dyx-btn', onClick: () => onChat && onChat({ prompt: '看我的抖音作品墙，挑 3 条最值得继续做的，告诉我各自的选题角度和拍法，再给 2 个新选题。' }) }, Icon('chat', 14), '让 Agent 选题')),
        error ? h('p', { className: 'dy-msg dy-msg-err' }, error) : null,
        rows.length === 0 && !loading
          ? h(EmptyState, {
              title: '本地库没有匹配内容',
              hint: loggedIn ? '试试清空搜索，或先在概览里同步一次。' : '先登录抖音，再同步内容库。',
              action: loggedIn ? null : h('button', { className: 'dyx-btn dyx-btn-primary', onClick: onNeedLogin }, '登录抖音'),
            })
          : kind === 'videos'
            ? h('div', { className: 'dyx-grid' }, rows.map((row) => h(VideoCard, { row, key: row.id, onOpen })))
            : h('div', { className: 'dyx-list' }, rows.map((row, i) =>
                h('div', { className: 'dyx-row', key: row.id, onClick: () => onOpen(row) },
                  h('span', { className: 'dyx-row-idx' }, String(i + 1)),
                  h('div', { className: 'dyx-row-main' },
                    h('span', { className: 'dyx-row-title' }, row.title || '（无标题）'),
                    h('span', { className: 'dyx-row-sub' }, (row.author ? row.author + ' · ' : '') + (row.highQualityText ? '文案 ✓' : '无文案'))),
                  h('span', { className: 'dyx-row-side' }, fmtDay(row.collectTime || row.createTime))))),
        hasMore
          ? h('div', { className: 'dyx-more' },
              h('button', { className: 'dyx-btn', disabled: loading, onClick: () => fetchPage(rows.length, true) },
                loading ? '加载中…' : '加载更多（' + (total - rows.length) + '）'))
          : null);
    };

    /** Text backfill tab: what is missing, fill the next batch. */
    const TextTab = ({ onToast, onChat }) => {
      const [rows, setRows] = React.useState([]);
      const [total, setTotal] = React.useState(0);
      const [loading, setLoading] = React.useState(false);
      const [filling, setFilling] = React.useState(false);
      const t = fallbackT();

      const load = React.useCallback(async () => {
        setLoading(true);
        try {
          const res = await douyinCall(t, 'list', { kind: 'videos', missingText: true, limit: 60 });
          setRows(res.rows || []);
          setTotal(res.total || 0);
        } catch (err) {
          onToast(errText(err), true);
        } finally {
          setLoading(false);
        }
      }, [onToast]);

      React.useEffect(() => { load(); }, [load]);

      const onFill = React.useCallback(async () => {
        setFilling(true);
        try {
          const res = await douyinCall(t, 'fillText', { limit: 10 });
          if (res && res.error) {
            onToast('补文案失败：' + (res.error.message || res.error.code), true);
          } else {
            onToast('补文案完成：成功 ' + res.filled + ' / 请求 ' + res.requested + (res.failed && res.failed.length ? '，失败 ' + res.failed.length : ''));
            await load();
          }
        } catch (err) {
          onToast(errText(err), true);
        } finally {
          setFilling(false);
        }
      }, [onToast, load]);

      return h('div', null,
        h('h2', { className: 'dyx-h' }, '文案'),
        h('p', { className: 'dyx-sub' }, '缺 high_quality_text 的作品。补文案是逐条串行请求，每次最多 10 条。'),
        h('div', { className: 'dyx-toolbar' },
          h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } },
            loading ? '读取中…' : '缺文案 ' + total + ' 条'),
          h('button', { className: 'dyx-btn dyx-btn-primary', style: { marginLeft: 'auto' }, disabled: filling || total === 0, onClick: onFill },
            filling ? '补齐中…' : '补一批（10 条）'),
          h('button', { className: 'dyx-btn', onClick: load, disabled: filling }, Icon('refresh', 14), '刷新'),
          h('button', { className: 'dyx-btn', onClick: () => onChat && onChat({ prompt: '我缺一批抖音文案：用 douyin_library_query 拉 missingText 的作品，逐条写一版口播文案（每条 60 字内），然后调用 douyin_library_fill_text 写回本地库。' }) }, Icon('chat', 14), '让 Agent 补文案')),
        !loading && total === 0
          ? h(EmptyState, { title: '文案齐了', hint: '本地库里的作品都有 high_quality_text。' })
          : h('div', { className: 'dyx-list' }, rows.map((row, i) =>
              h('div', { className: 'dyx-row', key: row.id, onClick: () => copyText(row.id).then(() => onToast('已复制 item_id')).catch(() => {}) },
                h('span', { className: 'dyx-row-idx' }, String(i + 1)),
                h('div', { className: 'dyx-row-main' },
                  h('span', { className: 'dyx-row-title' }, row.title || '（无标题）'),
                  h('span', { className: 'dyx-row-sub' }, 'item_id ' + row.id)),
                h('span', { className: 'dyx-row-side' }, fmtDay(row.createTime))))));
    };


    /* ── 搬运：源链接 → 下载 → 竖屏成片 → 发布包 ───────────────────── */
    const PORTER_LABEL = {
      queued: '排队中', downloading: '下载中', downloaded: '已下载',
      rendering: '转码中', ready: '成片就绪', failed: '失败',
    };

    const PorterTab = ({ onToast, onChat, status }) => {
      const t = fallbackT();
      const tools = (status && status.porter) || null;
      const [url, setUrl] = React.useState('');
      const [meta, setMeta] = React.useState(null);
      const [busy, setBusy] = React.useState('');
      const [depError, setDepError] = React.useState('');
      const [jobs, setJobs] = React.useState([]);

      const loadJobs = React.useCallback(async () => {
        try {
          const res = await douyinCall(t, 'porterJobs', { limit: 12 });
          setJobs((res && res.jobs) || []);
        } catch { /* keep last snapshot */ }
      }, []);

      React.useEffect(() => { loadJobs(); }, [loadJobs]);

      React.useEffect(() => {
        if (!jobs.some((j) => j.status === 'queued' || j.status === 'downloading' || j.status === 'rendering')) return undefined;
        const timer = setInterval(loadJobs, 2500);
        return () => clearInterval(timer);
      }, [jobs, loadJobs]);

      const inspect = async () => {
        const value = String(url || '').trim();
        if (!value) { onToast('先粘一个视频链接', true); return; }
        setBusy('inspect'); setMeta(null);
        try {
          const res = await withTimeout(douyinCall(t, 'porterInspect', { url: value }), 20000, '解析超时（20 秒）：这台机器可能连不上源站，设 DOUYIN_PORTER_PROXY 代理后重试。');
          if (res && res.ok === false) throw new Error(res.error && res.error.message ? res.error.message : '解析失败');
          setMeta(res); onToast('解析成功');
        } catch (err) {
          const raw = errText(err);
          const hint = /Connection reset|Unable to download|timed out|Failed to resolve|SSL|proxy/i.test(raw)
            ? '连不上源站：检查代理是否在运行（默认读 https_proxy/http_proxy/系统代理），或显式设 DOUYIN_PORTER_PROXY。'
            : raw;
          setDepError(hint); onToast(hint, true);
        }
        setBusy('');
      };

      const download = async () => {
        const value = String(url || '').trim();
        if (!value) { onToast('先粘一个视频链接', true); return; }
        setBusy('download');
        try {
          await withTimeout(douyinCall(t, 'porterDownload', {
            url: value, title: meta && meta.title, uploader: meta && meta.uploader, duration: meta && meta.duration,
          }), 20000, '提交超时，稍后在任务列表看状态');
          onToast('已开始下载，完成后会自动刷新');
          loadJobs();
        } catch (err) { onToast(errText(err), true); }
        setBusy('');
      };

      const render = async (id) => {
        try {
          await douyinCall(t, 'porterRender', { id });
          onToast('开始转竖屏，稍等');
          loadJobs();
        } catch (err) { onToast(errText(err), true); }
      };

      const copyPath = (value) => {
        if (!value) return;
        copyText(value).then(() => onToast('已复制路径')).catch(() => {});
      };


      return h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } },
          h('h2', { className: 'dyx-h', style: { margin: 0 } }, '搬运'),
          onChat
            ? h('button', { className: 'dyx-btn dyx-btn-ghost', style: { marginLeft: 'auto' }, onClick: () => onChat({ prompt: '我在搬运一条外部视频：先用 douyin_porter_probe 看依赖，再按我给的外链解析、下载、转竖屏，最后写 3 版标题和口播文案给我挑。' }) },
                Icon('chat', 14), '让 Agent 接手')
            : null),
        h('p', { className: 'dyx-sub' }, '外链 → 本地源片 → 1080×1920 成片。代理自动读 DOUYIN_PORTER_PROXY / https_proxy / http_proxy / 系统代理；发布仍在创作服务平台确认，素材需你拥有使用权。'),


        depError
          ? h('p', { className: 'dyx-sub', style: { color: 'var(--dsw-alias-label-warning)' } }, depError)
          : null,

        h('div', { className: 'dyx-porter-form' },
          h('input', {
            className: 'dyx-porter-input', value: url, placeholder: '粘贴YouTube / TikTok / X 视频链接',
            onChange: (e) => setUrl(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') inspect(); },
          }),
          h('button', { className: 'dyx-btn', onClick: inspect, disabled: busy === 'inspect' }, Icon(busy === 'inspect' ? 'loader' : 'search', 14), '解析'),
          h('button', { className: 'dyx-btn dyx-btn-primary', onClick: download, disabled: busy === 'download' }, Icon('download', 14), busy === 'download' ? '提交中…' : '下载源片')),


        meta && meta.ok !== false
          ? h('div', { className: 'dyx-porter-meta' },
              meta.thumbnail ? h('img', { src: meta.thumbnail, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : null,
              h('div', { className: 'dyx-porter-metainfo' },
                h('div', { className: 'dyx-porter-metatitle' }, meta.title || '（无标题）'),
                h('div', { className: 'dyx-porter-metasub' },
                  [meta.uploader, meta.duration ? meta.duration + ' 秒' : null, meta.extractor].filter(Boolean).join(' · '))),
              h('button', { className: 'dyx-btn dyx-btn-ghost', onClick: () => onChat({ prompt: '按这条外部视频写 3 版抖音标题（20 字内）、1 段口播文案（80 字内）和 5 个话题标签：' + (meta.title || url) }) },
                Icon('sparkles', 14), '写文案'))
          : null,

        h('div', { className: 'dyx-sec', style: { marginTop: 18 } }, h('h3', null, '任务'), h('span', null, jobs.length + ' 条')),
        jobs.length === 0
          ? h(EmptyState, { title: '还没有搬运任务', hint: '粘一条外链，先解析再下载。' })
          : h('div', { className: 'dyx-list' }, jobs.map((job, i) =>
              h('div', { className: 'dyx-row', key: job.id },
                h('span', { className: 'dyx-row-idx' }, String(i + 1)),
                h('div', { className: 'dyx-row-main' },
                  h('span', { className: 'dyx-row-title' }, job.title || job.url || job.id),
                  h('span', { className: 'dyx-row-sub' },
                    h('span', { className: 'dyx-pill' + (job.status === 'ready' ? ' ok' : job.status === 'failed' ? ' bad' : '') }, PORTER_LABEL[job.status] || job.status),
                    job.bytes ? ' 源片 ' + fmtBytes(job.bytes) : '',
                    job.outputBytes ? ' · 成片 ' + fmtBytes(job.outputBytes) : '',
                    job.note ? ' · ' + job.note : '')),
                h('div', { className: 'dyx-row-actions' },
                  job.status === 'downloaded' || job.status === 'ready' || job.status === 'failed'
                    ? h('button', { className: 'dyx-btn dyx-btn-ghost', onClick: () => render(job.id) }, Icon('video', 13), job.status === 'ready' ? '重转' : '转竖屏')
                    : null,
                  job.outputPath
                    ? h('button', { className: 'dyx-btn dyx-btn-ghost', onClick: () => copyPath(job.outputPath) }, Icon('copy', 13), '复制路径')
                    : null)))));
    };



    /** Export tab: format + kind + include text, then path and history. */
    const ExportTab = ({ onToast, onChat }) => {
      const [format, setFormat] = React.useState('markdown');
      const [kind, setKind] = React.useState('videos');
      const [includeText, setIncludeText] = React.useState(true);
      const [busy, setBusy] = React.useState(false);
      const [result, setResult] = React.useState(null);
      const [files, setFiles] = React.useState([]);
      const t = fallbackT();

      const loadFiles = React.useCallback(async () => {
        try {
          const res = await douyinCall(t, 'recentExports');
          setFiles(res.files || []);
        } catch { /* non-fatal */ }
      }, []);

      React.useEffect(() => { loadFiles(); }, [loadFiles]);

      const onExport = React.useCallback(async () => {
        setBusy(true);
        try {
          const res = await douyinCall(t, 'exportLibrary', { format, kind, includeText });
          setResult(res);
          onToast('已导出 ' + res.count + ' 条');
          await loadFiles();
        } catch (err) {
          onToast(errText(err), true);
        } finally {
          setBusy(false);
        }
      }, [format, kind, includeText, onToast, loadFiles]);

      return h('div', null,
        h('h2', { className: 'dyx-h' }, '导出'),
        h('p', { className: 'dyx-sub' }, '把本地库写成选题库 / 表格 / JSON，落在库目录 exports/ 下。'),
        h('div', { className: 'dyx-toolbar' },
          h('div', { className: 'dyx-seg' },
            h('button', { className: kind === 'videos' ? 'on' : '', onClick: () => setKind('videos') }, '作品'),
            h('button', { className: kind === 'favorites' ? 'on' : '', onClick: () => setKind('favorites') }, '收藏')),
          h('div', { className: 'dyx-seg' },
            ['markdown', 'csv', 'json'].map((f) =>
              h('button', { key: f, className: format === f ? 'on' : '', onClick: () => setFormat(f) }, f === 'markdown' ? 'Markdown' : f.toUpperCase()))),
          h('label', { className: 'dyx-check' },
            h('input', { type: 'checkbox', checked: includeText, onChange: (e) => setIncludeText(e.target.checked) }),
            '包含文案'),
          h('button', { className: 'dyx-btn', onClick: () => onChat && onChat({ prompt: '把我最近的作品整理成选题库：先 douyin_library_stats 看节奏和关键词，再按主题分组，输出下个月 4 周的发布排期。' }) },
            Icon('chat', 14), '让 Agent 整理'),
          h('button', { className: 'dyx-btn dyx-btn-primary', style: { marginLeft: 'auto' }, disabled: busy, onClick: onExport },
            Icon(busy ? 'loader' : 'download', 14), busy ? '导出中…' : '导出')),
        result
          ? h('div', { className: 'dyx-export-result' },
              h('span', null, '已写入 ' + result.count + ' 条 · ' + fmtBytes(result.bytes)),
              h('span', { style: { fontFamily: 'var(--dsw-font-mono,ui-monospace,monospace)' } }, result.path),
              h('button', {
                className: 'dyx-btn', style: { alignSelf: 'flex-start' },
                onClick: () => copyText(result.path).then(() => onToast('已复制路径')).catch(() => onToast('复制失败', true)),
              }, '复制路径'))
          : null,
        h('div', { className: 'dyx-sec', style: { marginTop: 18 } }, h('h3', null, '最近导出')),
        files.length
          ? h('div', { className: 'dyx-list' }, files.map((f) =>
              h('div', { className: 'dyx-row', key: f.path, onClick: () => copyText(f.path).then(() => onToast('已复制路径')).catch(() => {}) },
                h('div', { className: 'dyx-row-main' },
                  h('span', { className: 'dyx-row-title' }, f.name),
                  h('span', { className: 'dyx-row-sub' }, fmtTime(f.mtime)),
                ),
                h('span', { className: 'dyx-row-side' }, fmtBytes(f.bytes)))))
          : h('p', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '还没有导出文件。'));
    };

    /** Detail drawer: cover, metadata, full text. */
    const DetailDrawer = ({ row, onClose, onToast, onChat }) => {
      if (!row) return null;
      const text = row.highQualityText || '';
      return h('div', { className: 'dyx-detail' },
        h('div', { className: 'dyx-detail-head' },
          h('span', { className: 'dyx-detail-title' }, row.title || '（无标题）'),
          h('button', {
            className: 'dyx-btn dyx-btn-ghost', title: '交给对话处理这条作品', onClick: () => onChat({ row }),
          }, Icon('chat', 14), '在对话里处理'),
          h('button', {
            className: 'dyx-btn dyx-btn-ghost dyx-iconbtn', title: '复制 item_id',
            onClick: () => copyText(String(row.id)).then(() => onToast('已复制 item_id')).catch(() => onToast('复制失败', true)),
          }, Icon('copy', 14)),
          h('button', { className: 'dyx-btn dyx-btn-ghost dyx-iconbtn', title: '关闭', onClick: onClose }, Icon('close', 14))),
        h('div', { className: 'dyx-detail-body' },
          row.cover ? h('img', { className: 'dyx-detail-cover', src: row.cover, referrerPolicy: 'no-referrer', onError: (e) => { e.target.style.display = 'none'; } }) : null,
          h('div', { className: 'dyx-kv' }, h('span', { className: 'k' }, row.collectTime ? '收藏时间' : '发布时间'),
            h('span', { className: 'v' }, fmtTime(row.createTime || row.collectTime) || '—')),
          row.author ? h('div', { className: 'dyx-kv' }, h('span', { className: 'k' }, '作者'), h('span', { className: 'v' }, row.author)) : null,
          h('div', { className: 'dyx-kv' }, h('span', { className: 'k' }, 'item_id'), h('span', { className: 'v' }, String(row.id))),
          text
            ? h('div', { className: 'dyx-text' }, text)
            : h('p', { className: 'dyx-modal-note' }, '这条还没有文案，可在「文案」页批量补。')));
    };

    /** Login modal: QR as a data URL, one manual completion check. */
    const LoginModal = ({ onClose, onDone, onToast, force }) => {
      const [qr, setQr] = React.useState(null);
      const [busy, setBusy] = React.useState(true);
      const [checking, setChecking] = React.useState(false);
      const [note, setNote] = React.useState('');
      const t = fallbackT();
      const started = React.useRef(false);

      const begin = React.useCallback(async (force) => {
        setBusy(true);
        setNote('');
        try {
          const res = await douyinCall(t, 'loginBegin', { force: Boolean(force) });
          if (res && res.error) {
            setNote('发起登录失败：' + (res.error.message || res.error.code));
          } else if (res.loggedIn) {
            onToast('已有有效登录态，直接复用');
            onDone();
          } else {
            setQr(res);
            if (!res.qrDataUrl) setNote('二维码未能内联，路径：' + (res.qrImagePath || '未返回'));
          }
        } catch (err) {
          setNote(errText(err));
        } finally {
          setBusy(false);
        }
      }, [onToast, onDone]);

      React.useEffect(() => {
        if (started.current) return;
        started.current = true;
        begin(Boolean(force));
      }, [begin]);

      const check = React.useCallback(async () => {
        setChecking(true);
        setNote('');
        try {
          const res = await douyinCall(t, 'loginComplete');
          if (res && res.error) {
            setNote('确认失败：' + (res.error.message || res.error.code));
          } else if (res.ok) {
            onToast('登录成功');
            onDone();
          } else {
            setNote('还没有确认，扫完码稍等几秒再点一次。');
          }
        } catch (err) {
          setNote(errText(err));
        } finally {
          setChecking(false);
        }
      }, [onToast, onDone]);

      return h('div', { className: 'dyx-modal-mask', onClick: (e) => { if (e.target === e.currentTarget) onClose(); } },
        h('div', { className: 'dyx-modal' },
          h('h3', { style: { display: 'flex', alignItems: 'center', gap: 8 } }, h(BrandMark, { size: 20 }), '登录抖音'),
          h('div', { className: 'dyx-qr' },
            busy ? '正在获取二维码…'
              : qr && qr.qrDataUrl
                ? h('img', { src: qr.qrDataUrl, alt: '抖音登录二维码' })
                : '二维码不可用'),
          h('div', { className: 'dyx-modal-note' },
            qr && qr.expiresAtText ? '有效期至 ' + qr.expiresAtText : '二维码有效期以返回为准',
            h('br'),
            '打开抖音 App →「扫一扫」，完成后点下面的按钮核对。'),
          note ? h('div', { className: 'dyx-modal-note', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, note) : null,
          h('div', { style: { display: 'flex', gap: 8 } },
            h('button', { className: 'dyx-btn', onClick: onClose }, '取消'),
            h('button', { className: 'dyx-btn', disabled: busy, onClick: () => begin(true) }, '重新获取'),
            h('button', { className: 'dyx-btn dyx-btn-primary', disabled: busy || checking || !qr, onClick: check },
              checking ? '核对中…' : '我已扫码，检查登录'))));
    };

    /** The workbench shell. */
    const WorkbenchPanel = ({ onClose }) => {
      const t = fallbackT();
      const [tab, setTab] = React.useState(() => {
        try {
          const saved = window.sessionStorage.getItem(TAB_STORAGE_KEY);
          if (saved && NAV.some((item) => item.id === saved)) return saved;
        } catch (err) { /* private mode */ }
        return 'overview';
      });
      const [status, setStatus] = React.useState(null);
      const [stats, setStats] = React.useState(null);
      const [syncing, setSyncing] = React.useState(false);
      const [loginOpen, setLoginOpen] = React.useState(false);
      const [loginForce, setLoginForce] = React.useState(false);
      const [detail, setDetail] = React.useState(null);
      const [toast, setToast] = React.useState(null);
      const [profile, setProfile] = React.useState(null);
      const [menuOpen, setMenuOpen] = React.useState(false);
      const [autoSync, setAutoSync] = React.useState(false);

      const showToast = React.useCallback((text, isErr) => {
        setToast({ text, err: Boolean(isErr) });
        setTimeout(() => setToast((cur) => (cur && cur.text === text ? null : cur)), 3200);
      }, []);

      /** Every panel capability also exists as a tool; the panel only needs to
       *  hand the intent to a chat session so the user can keep editing there. */
      const onChatAnalyze = React.useCallback(() => {
        const ok = openChat('打开抖音工作台，先用 douyin_auth_status 看登录状态，再用 douyin_library_stats 汇总我的内容节奏（更新频率、空档、高频词、话题），最后给 5 个可执行的选题方向。');
        if (!ok) showToast('宿主没有提供对话入口，请在左侧新建会话后再试', true);
      }, [showToast]);

      const onChatRow = React.useCallback((ctx) => {
        const row = (ctx && ctx.row) || null;
        let prompt;
        if (row && row.id) {
          prompt = '抖音作品「' + (row.title || '（无标题）') + '」（item_id ' + row.id + '）帮我处理：先用 douyin_video_text 确认这条有没有文案，没有就补一份；然后给出 3 个改写版本，并判断它适合做成什么选题。';
        } else if (ctx && typeof ctx.prompt === 'string' && ctx.prompt) {
          prompt = ctx.prompt;
        } else {
          prompt = '打开抖音工作台，先用 douyin_library_query 拉我最近的作品，按时间倒序列出标题和文案有无，然后给 3 个我能马上拍的选题。';
        }
        const ok = openChat(prompt);
        if (!ok) showToast('宿主没有提供对话入口，请在左侧新建会话后再试', true);
      }, [showToast]);

      const refresh = React.useCallback(async () => {
        try {
          const [s, st, p] = await Promise.all([
            douyinCall(t, 'status'),
            douyinCall(t, 'stats'),
            douyinCall(t, 'profile').catch(() => null),
          ]);
          setStatus(s);
          setStats(st);
          if (p) setProfile(p);
        } catch (err) {
          showToast(errText(err), true);
        }
      }, [t, showToast]);

      React.useEffect(() => { refresh(); }, [refresh]);

      // Data written from a chat session (sync / fill text / export) refreshes
      // the panel in place, so both surfaces always show the same library.
      React.useEffect(() => {
        const off = subscribeChange(() => { refresh(); });
        const onFocus = () => { refresh(); };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        return () => {
          off();
          window.removeEventListener('focus', onFocus);
          document.removeEventListener('visibilitychange', onFocus);
        };
      }, [refresh]);

      React.useEffect(() => {
        try { window.sessionStorage.setItem(TAB_STORAGE_KEY, tab); } catch (err) { /* private mode */ }
      }, [tab]);

      React.useEffect(() => {
        try { if (window.localStorage.getItem(AUTO_SYNC_KEY) === '1') setAutoSync(true); } catch (err) { /* private mode */ }
      }, []);

      const onSync = React.useCallback(async () => {
        setMenuOpen(false);
        setSyncing(true);
        try {
          const res = await douyinCall(t, 'syncNow', { scope: 'all', maxPages: 30 });
          if (res && res.error) {
            showToast('同步失败：' + (res.error.message || res.error.code), true);
          } else {
            const v = res.videos ? (res.videos.added ?? 0) + (res.videos.updated ?? 0) : 0;
            const f = res.favorites ? (res.favorites.added ?? 0) + (res.favorites.updated ?? 0) : 0;
            showToast('同步完成：作品 ' + v + ' 条变动，收藏 ' + f + ' 条变动');
          }
          await refresh();
        } catch (err) {
          showToast(errText(err), true);
        } finally {
          setSyncing(false);
        }
      }, [t, refresh, showToast]);

      const toggleAutoSync = React.useCallback(() => {
        setAutoSync((prev) => {
          const next = !prev;
          try { window.localStorage.setItem(AUTO_SYNC_KEY, next ? '1' : '0'); } catch (err) { /* private mode */ }
          showToast(next ? '已开启自动同步：每 10 分钟拉一次' : '已关闭自动同步');
          return next;
        });
      }, [showToast]);

      React.useEffect(() => {
        if (!autoSync) return undefined;
        const timer = setInterval(() => { onSync(); }, AUTO_SYNC_MS);
        return () => clearInterval(timer);
      }, [autoSync, onSync]);

      const auth = (status && status.auth) || {};
      const loggedIn = Boolean(auth.loggedIn);
      const cliReady = Boolean(status && status.cli && status.cli.available);
      const lib = (status && status.library) || {};

      const body = tab === 'overview'
        ? h(OverviewTab, {
            stats, status, syncing, onSync,
            onLogin: () => setLoginOpen(true),
            onGo: setTab,
            onChat: onChatAnalyze,
          })
        : tab === 'videos' || tab === 'favorites'
          ? h(VideosTab, {
              kind: tab === 'videos' ? 'videos' : 'favorites',
              loggedIn,
              onNeedLogin: () => setLoginOpen(true),
              onOpen: (row) => setDetail(row),
              onChat: onChatRow,
            })
          : tab === 'text'
            ? h(TextTab, { onToast: showToast, onChat: onChatRow })
            : tab === 'porter'
              ? h(PorterTab, { onToast: showToast, onChat: onChatRow, status })
              : h(ExportTab, { onToast: showToast, onChat: onChatRow });

      const statusTitle = cliReady
        ? (loggedIn ? 'CLI 已就绪，账号已登录' : 'CLI 已就绪，等待扫码登录')
        : '未检测到抖音 CLI';

      const nickname = (profile && profile.nickname) || (loggedIn ? '我的抖音' : '未登录');
      const initial = String(nickname).trim().slice(0, 1) || '抖';
      const lastSync = fmtTime(stats && stats.synced ? stats.synced.lastVideoSyncAt : null);
      const openIdTail = profile && profile.openId ? '…' + String(profile.openId).slice(-6) : null;

      const menu = menuOpen
        ? h('div', { className: 'dyx-menu', onClick: (e) => e.stopPropagation() },
            h('div', { className: 'dyx-menu-head' },
              profile && profile.avatarUrl
                ? h('img', { className: 'dyx-avatar dyx-avatar-lg', src: profile.avatarUrl, alt: '' })
                : h('span', { className: 'dyx-avatar dyx-avatar-lg' + (loggedIn ? ' dyx-avatar-on' : '') }, initial),
              h('div', { className: 'dyx-menu-id' },
                h('b', null, nickname),
                h('span', null, loggedIn
                  ? (openIdTail ? 'open_id ' + openIdTail : '已授权')
                  : (cliReady ? '未登录，点「换号登录」扫码' : '未检测到抖音 CLI')))),
            h('div', { className: 'dyx-menu-sep' }),
            h('button', {
              className: 'dyx-menu-item', disabled: syncing || !cliReady || !loggedIn, onClick: onSync,
            },
              Icon(syncing ? 'loader' : 'refresh', 15),
              h('span', null, '同步'),
              h('em', null, syncing ? '进行中…' : (lastSync ? '上次 ' + lastSync : '还没同步'))),
            h('button', { className: 'dyx-menu-item', onClick: toggleAutoSync },
              Icon('clock', 15),
              h('span', null, '自动同步'),
              h('em', null, autoSync ? '每 10 分钟' : '已关闭'),
              h('i', { className: 'dyx-switch' + (autoSync ? ' dyx-switch-on' : '') })),
            h('div', { className: 'dyx-menu-sep' }),
            h('button', {
              className: 'dyx-menu-item',
              onClick: () => { setMenuOpen(false); setLoginForce(loggedIn); setLoginOpen(true); },
            }, Icon('login', 15), h('span', null, loggedIn ? '换号登录' : '扫码登录')),
            h('button', {
              className: 'dyx-menu-item', disabled: !loggedIn,
              onClick: async () => {
                setMenuOpen(false);
                try {
                  const res = await douyinCall(t, 'logout');
                  if (res && res.error) showToast('退出失败：' + (res.error.message || res.error.code), true);
                  else showToast('已退出抖音登录态');
                  await refresh();
                } catch (err) { showToast(errText(err), true); }
              },
            }, Icon('logout', 15), h('span', null, '退出登录')),
            h('button', {
              className: 'dyx-menu-item',
              onClick: () => {
                setMenuOpen(false);
                copyText(lib.dir || '').then(() => showToast('已复制本地库路径')).catch(() => showToast('复制失败', true));
              },
            }, Icon('copy', 15), h('span', null, '复制本地库路径'), h('em', null, '库')))
        : null;

      return h('div', { className: 'dyx-root', onClick: () => { if (menuOpen) setMenuOpen(false); } },
        h('div', { className: 'dyx-topbar' },
          h('div', { className: 'dyx-brand' },
            h(BrandMark, { size: 20 }),
            h('span', null, '抖音工作台')),
          h('div', { className: 'dyx-spacer' }),
          h('div', { className: 'dyx-tabs', role: 'tablist' },
            NAV.map((item) =>
              h('button', {
                key: item.id,
                className: 'dyx-tabbtn' + (tab === item.id ? ' dyx-tabbtn-on' : ''),
                onClick: () => { setMenuOpen(false); setTab(item.id); },
                title: item.label,
              },
                Icon(item.icon, 13),
                h('span', null, item.label),
                item.id === 'videos' && stats ? h('span', { className: 'dyx-tabcount' }, String(stats.videoCount)) : null,
                item.id === 'favorites' && stats ? h('span', { className: 'dyx-tabcount' }, String(stats.favoriteCount)) : null))),
          h('button', {
            className: 'dyx-avatar-btn',
            title: loggedIn ? nickname + ' · 账号菜单' : statusTitle,
            'aria-expanded': menuOpen ? 'true' : 'false',
            onClick: (e) => { e.stopPropagation(); setMenuOpen(!menuOpen); },
          },
            profile && profile.avatarUrl
              ? h('img', { className: 'dyx-avatar', src: profile.avatarUrl, alt: '' })
              : h('span', { className: 'dyx-avatar' + (loggedIn ? ' dyx-avatar-on' : '') }, initial),
            Icon('chevron', 12))),
        menu,
        h('div', { className: 'dyx-main' }, body),
        detail ? h(DetailDrawer, { row: detail, onClose: () => setDetail(null), onToast: showToast, onChat: onChatRow }) : null,
        loginOpen ? h(LoginModal, {
          force: loginForce,
          onToast: showToast,
          onClose: () => setLoginOpen(false),
          onDone: () => { setLoginOpen(false); refresh(); },
        }) : null,
        toast ? h('div', { className: 'dyx-toast' + (toast.err ? ' dyx-toast-err' : '') }, toast.text) : null);
    };

    /** The workbench page mounted into the host `main` slot (key = PANEL_KEY). */
    const MainPage = () => h(WorkbenchPanel, { onClose: () => closeWorkbench() });

    /** Rail icon shown in the sidebar's global-panel list. */
    const PanelIcon = () => h(BrandMark, { size: 18 });

    const FootButton = ({ wide, onOpen }) =>
      h('button', {
        type: 'button',
        className: 'dyx-footbtn',
        onClick: onOpen,
        title: '抖音工作台',
        'aria-label': '抖音工作台',
      },
        h(BrandMark, { size: 18 }),
        wide ? h('span', null, '抖音') : null);

    const inject = ['connection', 'slots', 'locale', 'layout'];

    function apply(c) {
      connectionSvc = c.get('connection');
      const slots = c.get('slots');
      if (slots === undefined) return;
      layoutSvc = c.get('layout') || c.layout || null;
      uiSvc = c.get('uiWorkspace') || c.uiWorkspace || c.get('workspace') || null;
      eventSvc = c.get('remote') || c.remote || null;
      const locale = c.get('locale');
      if (locale !== undefined && typeof locale.register === 'function') {
        c.effect(() => locale.register(NS, DICTS), 'douyin: dictionaries');
      }
      const bound = (locale !== undefined && typeof locale.bind === 'function') ? locale.bind(NS) : null;
      const label = bound === null ? fallbackT() : bound;

      c.effect(() => slots.inject('settings.section', () => slots.register(
        { name: 'settings.section', id: 'douyin', order: 21, label: () => label('tab'), locale: NS },
        (props) => h(SettingsPage, { close: props.close, t: props.t === undefined ? bound : props.t }),
      )), 'douyin: settings section');

      c.effect(() => slots.inject('main', () => slots.register(
        { name: 'main', key: PANEL_KEY, locale: NS },
        () => h(MainPage, {}),
      )), 'douyin: workbench main panel');

      c.effect(() => slots.inject('sidebar.panellist', () => slots.register(
        { name: 'sidebar.panellist', id: PANEL_KEY, order: 14, locale: NS, label: '抖音工作台' },
        () => h(PanelIcon, {}),
      )), 'douyin: sidebar panel entry');

      if (layoutSvc !== null && layoutSvc.panelInfo && typeof layoutSvc.panelInfo.subscribe === 'function') {
        c.effect(() => {
          let remember = false;
          try {
            remember = window.sessionStorage.getItem(PANEL_STORAGE_KEY) === '1';
          } catch (err) { /* private mode */ }
          let ready = false;
          const sync = () => {
            if (!ready) return;
            try {
              const active = layoutSvc.panelInfo.getSnapshot() ? layoutSvc.panelInfo.getSnapshot().activePanelId : null;
              window.sessionStorage.setItem(PANEL_STORAGE_KEY, active === PANEL_KEY ? '1' : '0');
            } catch (err) { /* private mode */ }
          };
          const off = layoutSvc.panelInfo.subscribe(sync);
          const frame = requestAnimationFrame(() => {
            ready = true;
            const snapshot = layoutSvc.panelInfo.getSnapshot();
            if (remember && snapshot && snapshot.activePanelId === null) {
              try { layoutSvc.selectPanel(PANEL_KEY); } catch (err) { /* host rejected */ }
            }
            sync();
          });
          return () => {
            cancelAnimationFrame(frame);
            off();
          };
        }, 'douyin: panel restore');
      }

      c.effect(() => slots.inject('sidebar.footer.action', () => slots.register(
        { name: 'sidebar.footer.action', id: 'douyin', order: 12, label: '抖音工作台' },
        (props) => h(FootButton, { wide: props.wide !== false, onOpen: () => openWorkbench() }),
      )), 'douyin: sidebar entry');
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.NS = NS;
    exports.locales = DICTS;
    return module.exports;
  },
});
