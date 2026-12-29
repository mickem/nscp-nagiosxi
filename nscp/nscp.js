// NSClient++ component: the host tab. Everything from the agent is written with
// textContent, never as HTML.
(function () {
    'use strict';
    var root = document.getElementById('nscp-tab');
    if (!root || root.dataset.started) { return; }
    root.dataset.started = '1';

    var host = root.dataset.host, api = root.dataset.api, nsp = root.dataset.nsp;
    var admin = root.dataset.admin === '1';
    var configNote = root.dataset.configNote || '';

    function el(tag, attrs, children) {
        var e = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (k === 'text') { e.textContent = attrs[k]; }
            else if (k === 'on') { Object.keys(attrs.on).forEach(function (ev) { e.addEventListener(ev, attrs.on[ev]); }); }
            else { e.setAttribute(k, attrs[k]); }
        });
        (children || []).forEach(function (c) { if (c) { e.appendChild(c); } });
        return e;
    }

    function call(op, params, post) {
        var q = new URLSearchParams(Object.assign({ op: op, host: host }, params || {}));
        var opts = { credentials: 'same-origin' };
        if (post) {
            q.set('nsp', nsp);
            opts.method = 'POST';
            opts.body = q;
            opts.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
        }
        return fetch(post ? api : api + '?' + q.toString(), opts)
            .then(function (r) {
                // XI answers a timed-out session with a page of text, not JSON.
                return r.text().then(function (t) {
                    try { return JSON.parse(t); }
                    catch (e) { throw new Error(/session|log ?in/i.test(t) ? 'Your Nagios XI session has expired: reload the page.' : 'Unexpected answer (HTTP ' + r.status + ')'); }
                });
            })
            .then(function (j) { if (!j.ok) { throw new Error(j.error || ('HTTP ' + j.status)); } return j.data; });
    }

    // The pane sections are added to; useTab() moves it.
    var currentPane = root;
    function section(title, actions) {
        var body = el('div', { 'class': 'nscp-body' });
        var s = el('div', { 'class': 'nscp-section' }, [
            el('div', { 'class': 'nscp-head' }, [el('h5', { text: title })].concat(actions || [])),
            body
        ]);
        currentPane.appendChild(s);
        return body;
    }

    function status(body, text, cls) {
        body.textContent = '';
        body.appendChild(el('div', { 'class': cls || 'nscp-muted', text: text }));
    }

    function btn(label, fn, cls) {
        return el('button', { type: 'button', 'class': 'btn btn-xs btn-default ' + (cls || ''), text: label, on: { click: fn } });
    }

    function table(headers, rows) {
        return el('table', { 'class': 'table table-condensed table-striped nscp-table' }, [
            el('thead', {}, [el('tr', {}, headers.map(function (h) { return el('th', { text: h }); }))]),
            el('tbody', {}, rows)
        ]);
    }

    root.querySelector('.nscp-loading').remove();

    // --- sub-tabs --------------------------------------------------------------------
    // One tab on XI's host page, with its own row of tabs inside (as Icinga Web modules
    // do): each section loads the first time it is shown, and the last one shown is
    // remembered for the next host. Arrow keys move between tabs (WAI-ARIA tabs).
    var TABS = [
        { id: 'overview', label: 'Overview', icon: 'info' },
        { id: 'modules', label: 'Modules', icon: 'extension' },
        { id: 'queries', label: 'Queries', icon: 'playlist_add_check' },
        { id: 'settings', label: 'Settings', icon: 'tune' },
        { id: 'log', label: 'Log', icon: 'article' }
    ];
    var tabBar = el('div', { 'class': 'nscp-subtabs', role: 'tablist', 'aria-label': 'NSClient++' });
    var panes = {}, tabButtons = {}, badges = {}, loaders = {}, loaded = {};
    root.appendChild(tabBar);
    TABS.forEach(function (t) {
        badges[t.id] = el('span', { 'class': 'nscp-subtab-badge', hidden: '' });
        tabButtons[t.id] = el('button', { type: 'button', role: 'tab', id: 'nscp-subtab-' + t.id, 'aria-controls': 'nscp-pane-' + t.id,
            'aria-selected': 'false', tabindex: '-1', 'class': 'nscp-subtab', on: { click: function () { showTab(t.id, true); } } },
            [el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: t.icon }), document.createTextNode(' ' + t.label), badges[t.id]]);
        tabBar.appendChild(tabButtons[t.id]);
        panes[t.id] = el('div', { 'class': 'nscp-pane', role: 'tabpanel', id: 'nscp-pane-' + t.id, 'aria-labelledby': 'nscp-subtab-' + t.id, hidden: '' });
        root.appendChild(panes[t.id]);
    });
    tabBar.addEventListener('keydown', function (ev) {
        var i = TABS.findIndex(function (t) { return tabButtons[t.id] === document.activeElement; });
        if (i < 0) { return; }
        var j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[ev.key];
        if (j === undefined) { return; }
        ev.preventDefault();
        var t = TABS[(j + TABS.length) % TABS.length];
        showTab(t.id, true);
        tabButtons[t.id].focus();
    });
    function useTab(id) { currentPane = panes[id]; }
    function showTab(id, remember) {
        TABS.forEach(function (t) {
            var on = t.id === id;
            panes[t.id].hidden = !on;
            tabButtons[t.id].setAttribute('aria-selected', on ? 'true' : 'false');
            tabButtons[t.id].setAttribute('tabindex', on ? '0' : '-1');
            tabButtons[t.id].classList.toggle('nscp-subtab-on', on);
        });
        if (remember) { try { localStorage.setItem('nscp.subtab', id); } catch (e) { /* private mode */ } }
        if (!loaded[id] && loaders[id]) { loaded[id] = true; loaders[id](); }
    }
    // After a reload every section is stale: reload the one in view, the rest when next shown.
    function invalidate() {
        var shown = TABS.filter(function (t) { return !panes[t.id].hidden; })[0];
        loaded = {};
        if (shown) { showTab(shown.id, false); }
    }
    function setBadge(id, n, title, cls) {
        var b = badges[id];
        b.hidden = !n;
        b.textContent = n ? String(n) : '';
        b.className = 'nscp-subtab-badge' + (cls ? ' ' + cls : '');
        if (n) { b.title = title; } else { b.removeAttribute('title'); }
    }

    // --- overview --------------------------------------------------------------------
    useTab('overview');
    var agent = section('Agent', admin ? [btn('Reload configuration', function () {
        if (!confirm('Reload NSClient++ on ' + host + '? Modules restart with the configuration on disk.')) { return; }
        status(agent, 'Reload requested...');
        call('reload', {}, true).then(function () {
            setTimeout(function () { invalidate(); refreshBadges(); }, 3000);
        }).catch(function (e) { status(agent, e.message, 'nscp-error'); });
    })] : []);
    var glance = section('At a glance');
    function loadInfo() {
        status(agent, 'Loading...');
        Promise.all([call('info'), call('status').catch(function () { return null; })]).then(function (r) {
            var d = r[0] || {};
            agent.textContent = '';
            agent.appendChild(el('div', {}, [el('strong', { text: d.name || 'NSClient++' }), el('span', { text: ' ' + (d.version || '') })]));
            if (r[1] && r[1].context) {
                agent.appendChild(el('div', { 'class': 'nscp-muted', text: 'Settings: ' + r[1].context.replace(/^ini:\/\//, '') }));
            }
            if (configNote) {
                agent.appendChild(el('div', { 'class': 'nscp-config-note' }, [
                    el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: 'info' }),
                    el('span', { text: ' ' + configNote })
                ]));
            }
        }).catch(function (e) { status(agent, e.message, 'nscp-error'); });
    }
    function glanceItem(icon, text, tab, cls) {
        return el('button', { type: 'button', 'class': 'nscp-glance ' + (cls || ''), on: { click: function () { showTab(tab, true); tabButtons[tab].focus(); } } },
            [el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: icon }), el('span', { text: ' ' + text })]);
    }
    // The two badges come from two cheap calls made when the tab opens, so a problem
    // shows without opening its section: suggested modules not loaded, errors in the log.
    var glanceState = { suggested: null, errors: null };
    function renderGlance() {
        glance.textContent = '';
        var g = glanceState;
        if (g.suggested === null && g.errors === null) { status(glance, 'Loading...'); return; }
        if (g.suggested !== null) {
            glance.appendChild(g.suggested.length
                ? glanceItem('lightbulb', g.suggested.length + ' suggested module' + (g.suggested.length > 1 ? 's' : '') + ' not loaded: ' + g.suggested.join(', '), 'modules', 'nscp-glance-sug')
                : glanceItem('check_circle', 'Every module the agent suggests is loaded', 'modules', 'nscp-glance-ok'));
        }
        if (g.errors !== null) {
            glance.appendChild(g.errors.n
                ? glanceItem('error', g.errors.n + ' error' + (g.errors.n > 1 ? 's' : '') + ' in the recent log, newest: ' + g.errors.last, 'log', 'nscp-glance-err')
                : glanceItem('check_circle', 'No errors in the recent log', 'log', 'nscp-glance-ok'));
        }
    }
    function noteSuggestions(recs) {
        var missing = ((recs && recs.recommendations) || []).filter(function (r) { return !r.loaded; }).map(function (r) { return r.module; });
        glanceState.suggested = missing;
        setBadge('modules', missing.length, missing.length + ' suggested, not loaded', 'nscp-badge-sug');
        renderGlance();
    }
    function noteLog(entries) {
        var errs = (entries || []).filter(function (e) { return /^(error|critical)$/i.test(e.level || ''); });
        glanceState.errors = { n: errs.length, last: errs.length ? (errs[0].message || '').split(/\r?\n/)[0].slice(0, 120) : '' };
        setBadge('log', errs.length, errs.length + ' errors in the recent log', 'nscp-badge-warn');
        renderGlance();
    }
    // A section that is loading anyway sets its own badge: no second call for it.
    function refreshBadges() {
        if (!loaded.modules && !loaded.queries) {
            call('recommendations').then(noteSuggestions).catch(function () { glanceState.suggested = null; renderGlance(); });
        }
        if (!loaded.log) {
            call('logs').then(function (d) { noteLog(d.entries); }).catch(function () { glanceState.errors = null; renderGlance(); });
        }
    }
    loaders.overview = function () { loadInfo(); renderGlance(); };

    // --- modules ---------------------------------------------------------------------
    // Grouped and iconed as the NSClient++ web UI does (web/src/modules/groups.ts and
    // catalog.ts): by the category the agent reports in metadata.category, with the
    // same Material icons, which XI ships as the Material Symbols font. Each module is
    // in one group here: a database or container check is not repeated under Checks.
    var GROUPS = [
        { id: 'check', label: 'Checks' },
        { id: 'database', label: 'Databases' },
        { id: 'container', label: 'Containers & VMs' },
        { id: 'server', label: 'Servers' },
        { id: 'client', label: 'Clients' },
        { id: 'script', label: 'Scripts' },
        { id: 'scheduling', label: 'Scheduling & results' },
        { id: 'other', label: 'Other' }
    ];
    var CATEGORY_ICONS = {
        check: 'fact_check', database: 'dataset', container: 'view_in_ar', server: 'dns',
        client: 'send', script: 'code', scheduling: 'schedule', tool: 'handyman'
    };
    var MODULE_ICONS = {
        CheckActiveDirectory: 'account_tree', CheckDisk: 'storage', CheckDocker: 'view_in_ar',
        CheckEventLog: 'event_note', CheckExternalScripts: 'terminal', CheckHelpers: 'build',
        CheckHyperV: 'layers', CheckKubernetes: 'hub', CheckProxmox: 'layers', CheckLogFile: 'article',
        CheckNSCP: 'monitor_heart', CheckNet: 'lan', CheckPowershell: 'terminal', CheckSecurity: 'security',
        CheckSystem: 'computer', CheckSystemUnix: 'computer', CheckTaskSched: 'event_repeat',
        CheckWMI: 'manage_search', CheckWindowsApps: 'apps', CommandClient: 'terminal', SMTPClient: 'mail',
        SimpleCache: 'cached', SimpleFileWriter: 'save_alt', WEBServer: 'language'
    };
    function categoryOf(m) { return (m.metadata && m.metadata.category) || ''; }
    function groupOf(m) {
        var c = categoryOf(m);
        return GROUPS.some(function (g) { return g.id === c; }) ? c : 'other';
    }
    function icon(m) {
        return el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true',
            text: MODULE_ICONS[m.name] || CATEGORY_ICONS[categoryOf(m)] || 'extension' });
    }
    function byName(a, b) { return (a.name || '').localeCompare(b.name || ''); }

    // What a tick does, in the agent's terms: where it saves comes from the agent
    // (settings/status), who else writes there only from the host's _NSCP_CONFIG_NOTE.
    var settingsStore = '';
    function storeName() {
        if (!settingsStore) { return 'its settings'; }
        var m = /^ini:\/\/(.*)$/.exec(settingsStore);
        return m ? m[1] : settingsStore;
    }
    function hint() {
        var box = el('div', { 'class': 'nscp-hint' }, [
            el('div', { 'class': 'nscp-muted', text: 'Ticked = loaded and enabled. A change takes effect at once and the agent saves it to ' + storeName() + '.' })
        ]);
        if (configNote) {
            box.appendChild(el('div', { 'class': 'nscp-config-note' }, [
                el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: 'info' }),
                el('span', { text: ' ' + configNote })
            ]));
        }
        return box;
    }

    var addBtn = admin ? el('button', { type: 'button', 'class': 'btn btn-sm btn-primary nscp-add', on: { click: function () { openPicker(); } } },
        [el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: 'add' }), document.createTextNode(' Add module')]) : null;
    useTab('modules');
    var modules = section('Modules', [addBtn]);
    var notices = el('div', { 'class': 'nscp-notices' });
    modules.parentNode.insertBefore(notices, modules);
    var allModules = [], suggestions = {};

    // A toggle whose save failed: the change holds until the agent restarts.
    function notSaved(name, on, why) {
        var n = el('div', { 'class': 'nscp-notice' }, [
            el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: 'warning' }),
            el('span', { 'class': 'nscp-notice-text', text: ' ' + name + (on ? ' is loaded and enabled' : ' is unloaded and disabled')
                + ', but the agent could not save ' + storeName() + ', so this lasts only until it restarts. (' + why + ')' }),
            el('button', { type: 'button', 'class': 'nscp-modal-x', 'aria-label': 'Dismiss', on: { click: function () { n.remove(); } } },
                [el('span', { 'class': 'material-symbols-outlined', 'aria-hidden': 'true', text: 'close' })])
        ]);
        notices.appendChild(n);
    }
    function afterToggle(m, on) {
        return function (d) { if (d && d.saved === false) { notSaved(m.name, on, d.warning); } };
    }
    // Loading or unloading a module changes which queries exist.
    function queriesStale() { if (loaded.queries) { loadQueries(); } }

    // On: load + enable + save. Off: unload + disable + save. The button shows the new
    // state only once the agent has done all three.
    function toggle(m, on, button) {
        if (!on && !confirm('Unload and disable ' + m.name + ' on ' + host + '? Checks that use it fail until it is back.')) { return Promise.resolve(); }
        if (button) { button.disabled = true; button.classList.add('nscp-busy'); }
        return call('toggle', { module: m.id || m.name, state: on ? 'on' : 'off' }, true)
            .then(afterToggle(m, on))
            .then(function () { queriesStale(); return loadModules(); })
            .catch(function (e) {
                alert(e.message);
                if (button) { button.disabled = false; button.classList.remove('nscp-busy'); }
                return loadModules();
            });
    }

    function stateOf(m) {
        if (m.loaded && m.enabled) { return 'on'; }
        if (m.loaded) { return 'loaded'; }      // loaded now, not in the settings
        if (m.enabled) { return 'enabled'; }    // in the settings, not loaded (failed?)
        return 'off';
    }

    function tick(m) {
        var st = stateOf(m);
        var title = { on: 'Loaded and enabled. Click to unload and disable.',
            loaded: 'Loaded but not enabled: gone after a restart. Click to enable it too.',
            enabled: 'Enabled but not loaded: did it fail to load? Click to load it.',
            off: 'Not loaded. Click to load and enable.' }[st];
        // Unloading it would cut this tab off from the agent; api.php refuses it too.
        var keep = st === 'on' && /^webserver$/i.test(m.name);
        if (keep) { title = 'Loaded and enabled. This tab reaches the agent through it, so it can only be unloaded on the agent itself.'; }
        var b = el('button', { type: 'button', 'class': 'nscp-tick nscp-tick-' + st, title: title, 'aria-pressed': st === 'on' ? 'true' : 'false',
            'aria-label': (st === 'on' ? 'Disable ' : 'Enable ') + m.name },
            [el('span', { 'class': 'material-symbols-outlined', 'aria-hidden': 'true',
                text: st === 'on' ? 'check_box' : (st === 'off' ? 'check_box_outline_blank' : 'indeterminate_check_box') })]);
        if (admin && !keep) { b.addEventListener('click', function () { toggle(m, st !== 'on', b); }); }
        else { b.disabled = true; }
        return b;
    }

    function moduleRow(m, extra) {
        var sug = suggestions[m.name];
        // Every module the agent suggests says so. One that is still off stands out, with
        // the reason under it; one already on gets a quiet badge, the reason on hover.
        var sugOff = sug && stateOf(m) !== 'on';
        var why = sug ? (sug.evidence || 'Suggested by the agent') + ((sug.commands && sug.commands.length) ? ' Adds ' + sug.commands.join(', ') + '.' : '') : '';
        var desc = el('div', { 'class': 'nscp-mod-desc' }, [document.createTextNode(m.description || m.title || '')]);
        if (sugOff) {
            desc.appendChild(el('div', { 'class': 'nscp-sug-why' }, [
                el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: 'lightbulb' }),
                document.createTextNode(' ' + why)
            ]));
        }
        var badges = el('span', { 'class': 'nscp-badges' }, [
            sug ? el('span', { 'class': 'nscp-badge ' + (sugOff ? 'nscp-badge-sug' : 'nscp-badge-sug-on'), title: (sug.baseline ? 'Baseline: ' : 'Found on this machine: ') + why,
                text: sug.baseline ? 'suggested \u00b7 baseline' : 'suggested' }) : null,
            m.experimental ? el('span', { 'class': 'nscp-badge', text: 'experimental' }) : null,
            stateOf(m) === 'loaded' ? el('span', { 'class': 'nscp-badge nscp-badge-warn', text: 'not saved' }) : null,
            stateOf(m) === 'enabled' ? el('span', { 'class': 'nscp-badge nscp-badge-warn', text: 'not loaded' }) : null
        ]);
        return el('div', { 'class': 'nscp-mod' + (sugOff ? ' nscp-mod-sug' : '') }, [
            extra || tick(m),
            icon(m),
            el('div', { 'class': 'nscp-mod-main' }, [el('div', {}, [el('strong', { text: m.name }), badges]), desc])
        ]);
    }

    // Groups in GROUPS order, modules by name; empty groups left out.
    function grouped(list, row) {
        var out = [];
        GROUPS.forEach(function (g) {
            var items = list.filter(function (m) { return groupOf(m) === g.id; }).sort(byName);
            if (!items.length) { return; }
            out.push(el('div', { 'class': 'nscp-group' }, [el('div', { 'class': 'nscp-group-title', text: g.label + ' (' + items.length + ')' })].concat(items.map(row))));
        });
        return out;
    }

    function loadModules() {
        if (!allModules.length) { status(modules, 'Loading...'); }
        // Suggestions are best-effort: an agent without discovery still lists its modules.
        return Promise.all([call('modules'), call('recommendations').catch(function () { return null; }),
            call('status').catch(function () { return null; })]).then(function (r) {
            allModules = r[0] || [];
            settingsStore = (r[2] && r[2].context) || '';
            suggestions = {};
            ((r[1] && r[1].recommendations) || []).forEach(function (x) { suggestions[x.module] = x; });
            if (r[1]) { noteSuggestions(r[1]); }
            var shown = allModules.filter(function (m) { return m.loaded || m.enabled || suggestions[m.name]; });
            modules.textContent = '';
            grouped(shown, function (m) { return moduleRow(m); }).forEach(function (g) { modules.appendChild(g); });
            modules.appendChild(hint());
        }).catch(function (e) { status(modules, e.message, 'nscp-error'); });
    }

    // --- the Add module popup ----------------------------------------------------------
    function openPicker() {
        var rest = allModules.filter(function (m) { return !(m.loaded || m.enabled || suggestions[m.name]); });
        var list = el('div', { 'class': 'nscp-modal-list' });
        var search = el('input', { type: 'search', 'class': 'form-control input-sm', placeholder: 'Filter modules...' });
        var overlay, dialog;
        function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
        function onKey(ev) { if (ev.key === 'Escape') { close(); } }
        function render() {
            var q = search.value.toLowerCase();
            var hits = rest.filter(function (m) { return !q || (m.name + ' ' + (m.description || '')).toLowerCase().indexOf(q) >= 0; });
            list.textContent = '';
            if (!hits.length) { list.appendChild(el('div', { 'class': 'nscp-muted', text: rest.length ? 'No module matches.' : 'Every module is already in the list.' })); return; }
            grouped(hits, function (m) {
                var add = el('button', { type: 'button', 'class': 'btn btn-xs btn-success', text: 'Add', on: { click: function () {
                    add.disabled = true; add.textContent = 'Adding...';
                    call('toggle', { module: m.id || m.name, state: 'on' }, true)
                        .then(afterToggle(m, true))
                        .then(function () { close(); queriesStale(); return loadModules(); })
                        .catch(function (e) { alert(e.message); add.disabled = false; add.textContent = 'Add'; loadModules(); });
                } } });
                return moduleRow(m, add);
            }).forEach(function (g) { list.appendChild(g); });
        }
        search.addEventListener('input', render);
        dialog = el('div', { 'class': 'nscp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Add a module' }, [
            el('div', { 'class': 'nscp-modal-head' }, [
                el('h4', { text: 'Add a module to ' + host }),
                el('button', { type: 'button', 'class': 'nscp-modal-x', 'aria-label': 'Close', on: { click: function () { close(); } } },
                    [el('span', { 'class': 'material-symbols-outlined', 'aria-hidden': 'true', text: 'close' })])
            ]),
            search,
            list,
            hint()
        ]);
        overlay = el('div', { 'class': 'nscp-overlay', on: { click: function (ev) { if (ev.target === overlay) { close(); } } } }, [dialog]);
        document.body.appendChild(overlay);
        document.addEventListener('keydown', onKey);
        render();
        search.focus();
    }

    // --- queries ---------------------------------------------------------------------
    // As the NSClient++ web UI's queries page (web/src/pages/Queries.tsx): tags and icons
    // from its catalog (web/src/modules/catalog.ts, CHECK_TAGS and CHECKS), the same
    // Material icons by their Symbols names. An alias is tagged as the command it runs,
    // read off its description. Keep in step with catalog.ts.
    var CHECK_TAGS = [
        ['cpu', 'CPU', 'memory'], ['memory', 'Memory', 'sd_storage'], ['disk', 'Disk', 'storage'],
        ['files', 'Files', 'folder'], ['network', 'Network', 'lan'], ['web', 'Web', 'language'],
        ['process', 'Processes', 'apps'], ['service', 'Services', 'settings_applications'],
        ['system', 'System', 'computer'], ['hardware', 'Hardware', 'developer_board'],
        ['updates', 'Updates', 'system_update_alt'], ['time', 'Time', 'schedule'], ['logs', 'Logs', 'article'],
        ['security', 'Security', 'security'], ['users', 'Users', 'person'], ['directory', 'Active Directory', 'account_tree'],
        ['database', 'Database', 'dataset'], ['container', 'Containers', 'view_in_ar'],
        ['virtualization', 'Virtualization', 'layers'], ['cluster', 'Cluster', 'hub'],
        ['rds', 'Remote Desktop', 'desktop_windows'], ['printing', 'Printing', 'print'],
        ['scheduling', 'Scheduling', 'event_repeat'], ['remote', 'Remote agent', 'settings_remote'],
        ['submit', 'Submit result', 'send'], ['agent', 'Agent', 'monitor_heart'], ['helper', 'Helpers', 'build']
    ].map(function (t) { return { id: t[0], label: t[1], icon: t[2] }; });
    var TAG = {};
    CHECK_TAGS.forEach(function (t) { TAG[t.id] = t; });
    // command: 'tag tag' or ['tag tag', 'own icon']; the first tag gives the icon.
    var CHECKS = {
        check_ad_replication: 'directory', check_secure_channel: 'directory security', check_kdc: 'directory security',
        check_drivesize: 'disk', check_files: 'files', check_single_file: 'files', check_largest_files: 'files disk',
        check_disk_io: 'disk', check_disk_write: 'disk', check_disk_health: 'disk hardware', check_smart: 'disk hardware',
        check_mount: 'disk', check_storagepool: 'disk', check_shadowcopy: 'disk', check_fsrm_quota: 'disk files',
        check_uncpath: 'disk network', check_share: 'files network', check_smb_client: 'network files',
        check_docker: 'container', check_docker_info: 'container', check_docker_stats: 'container',
        check_docker_restarts: 'container', check_docker_df: 'container disk', check_kubernetes: 'container cluster',
        check_pods: 'container cluster', check_nodes: 'container cluster', check_workloads: 'container cluster',
        check_hyperv_host: 'virtualization', check_hyperv_cpu: 'virtualization cpu', check_hyperv_vms: 'virtualization',
        check_hyperv_switches: 'virtualization network', check_proxmox: 'virtualization cluster',
        check_proxmox_vms: 'virtualization', check_proxmox_nodes: 'virtualization cluster', check_proxmox_storage: 'virtualization disk',
        check_eventlog: ['logs', 'event_note'], check_logfile: 'logs files', check_csv: 'files',
        check_always_ok: 'helper', check_always_warning: 'helper', check_always_critical: 'helper', check_ok: 'helper',
        check_warning: 'helper', check_critical: 'helper', check_multi: 'helper', check_negate: 'helper',
        check_timeout: 'helper', check_and_forward: 'helper submit', filter_perf: 'helper', render_perf: 'helper',
        xform_perf: 'helper', check_version: 'agent', check_cache: ['helper', 'cached'], list_cache: ['helper', 'cached'],
        run_schedules: ['scheduling', 'schedule'],
        check_nscp: 'agent', check_nscp_version: 'agent', check_nscp_update: 'agent updates',
        check_mssql: 'database', check_mssql_query: 'database', check_mssql_databases: 'database', check_mssql_backup: 'database',
        check_mssql_jobs: 'database', check_mssql_sessions: 'database', check_mssql_blocking: 'database',
        check_mssql_counters: 'database', check_mssql_availability_groups: 'database cluster', check_mssql_waits: 'database',
        check_mssql_tempdb: 'database', check_mssql_integrity: 'database', check_mssql_transactions: 'database',
        check_mysql: 'database', check_mysql_query: 'database',
        check_ping: 'network', check_tcp: 'network', check_ssh: 'network', check_dns: 'network', check_domain: 'network',
        check_connections: 'network', check_radius: 'network security', check_ntp_offset: 'time network',
        check_http: 'web network', check_nsclient_web_online: 'web agent', check_apache_status: 'web',
        check_nginx_status: 'web', check_phpfpm_status: 'web', check_tomcat_status: 'web', check_jvm: 'web process',
        check_certificate: 'security', check_firewall: 'security network', check_firewall_rules: 'security network',
        check_nla: 'network security', check_users: 'users security', check_local_accounts: 'users security',
        check_group_members: 'users security', check_antivirus: 'security', check_defender: 'security',
        check_bitlocker: 'security disk', check_secureboot: 'security hardware', check_file_security: 'security files',
        check_activation: 'system',
        check_cpu: 'cpu', check_load: 'cpu', check_cpu_utilization: 'cpu', check_cpu_frequency: 'cpu hardware',
        check_memory: 'memory', check_pagefile: 'memory', check_swap_io: 'memory', check_kernel_memory: 'memory system',
        check_kernel_stats: 'system', check_uptime: ['system', 'timer'], check_os_version: 'system', check_hostname: 'system',
        check_pdh: 'system', check_registry_key: 'system', check_registry_value: 'system', check_installed_software: 'system',
        check_service: 'service', check_process: 'process', check_process_history: 'process', check_process_history_new: 'process',
        check_network: 'network', check_hardware: 'hardware', check_gpu: 'hardware', check_vmware_guest: 'virtualization cpu memory',
        check_temperature: ['hardware', 'thermostat'], check_sensors: 'hardware', check_battery: ['hardware', 'battery_full'],
        check_os_updates: 'updates', check_patch_age: 'updates', check_pending_reboot: 'updates system',
        check_printqueue: 'printing', check_printjobs: 'printing', check_w32time: 'time',
        check_tasksched: 'scheduling', check_wmi: ['system', 'manage_search'],
        check_nps_auth: 'network security', check_nps_accounting: 'network security', check_nps_counters: 'network security',
        check_dhcp_scopes: 'network', check_dhcp_server: 'network', check_cluster_groups: 'cluster',
        check_cluster_resources: 'cluster', check_cluster_nodes: 'cluster', check_cluster_networks: 'cluster network',
        check_iis_app_pools: 'web', check_iis_sites: 'web', check_iis_worker_processes: 'web process',
        check_iis_request_queues: 'web', check_rds_licenses: 'rds', check_rds_sessions: 'rds users',
        check_rds_session_load: 'rds', check_rds_experience: 'rds network', check_rds_broker: 'rds',
        check_nrpe: 'remote', nrpe_query: 'remote', exec_nrpe: 'remote', nrpe_forward: 'remote', check_remote_nscp: 'remote',
        remote_nscp_query: 'remote', remote_nscpforward: 'remote', check_mk_query: 'remote', submit_nrpe: 'submit remote',
        submit_nsca: 'submit', submit_nsca_ng: 'submit', submit_nrdp: 'submit', submit_gearman: 'submit',
        submit_graphite: 'submit', submit_icinga: 'submit', submit_smtp: 'submit', submit_syslog: 'submit'
    };
    var WRAPPERS = { filter_perf: 1, render_perf: 1, xform_perf: 1, check_negate: 1, check_timeout: 1, check_and_forward: 1, check_multi: 1 };
    function checkTags(name) {
        var e = CHECKS[name];
        return e ? (typeof e === 'string' ? e : e[0]).split(' ') : [];
    }
    function checkIcon(name) {
        var e = CHECKS[name];
        if (!e) { return 'playlist_add_check'; }
        return typeof e === 'string' ? TAG[e.split(' ')[0]].icon : e[1];
    }
    // "Alias for: check_cpu warn=..." -> check_cpu; a wrapper answers the command it wraps.
    function aliasTarget(desc) {
        var m = /^\s*(?:Alias for|Alternative name for):\s*(\S+)([\s\S]*)$/.exec(desc || '');
        if (!m) { return null; }
        var w = WRAPPERS[m[1]] ? /(?:^|\s)command=(\S+)/.exec(m[2]) : null;
        return w ? w[1] : m[1];
    }
    function sym(name, cls) { return el('span', { 'class': 'material-symbols-outlined ' + (cls || 'nscp-icon'), 'aria-hidden': 'true', text: name }); }

    useTab('queries');
    var queries = section('Queries');
    var qSearch = el('input', { type: 'search', 'class': 'form-control input-sm nscp-q-search', placeholder: 'Find a query: name, module, tag...' });
    var qTags = el('div', { 'class': 'nscp-chips' });
    var qList = el('div', { 'class': 'nscp-q-list' });
    var picked = {};
    var qRows = [];
    var openPanel = null;

    function tagChip(t, count, small) {
        var on = !!picked[t.id];
        var c = el('button', { type: 'button', 'class': 'nscp-chip' + (on ? ' nscp-chip-on' : '') + (small ? ' nscp-chip-sm' : ''),
            'aria-pressed': on ? 'true' : 'false', title: on ? 'Show all again' : 'Show only ' + t.label },
            [sym(t.icon), document.createTextNode(' ' + t.label + (count !== undefined ? ' ' : '')), count !== undefined ? el('span', { 'class': 'nscp-chip-n', text: String(count) }) : null]);
        c.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (picked[t.id]) { delete picked[t.id]; } else { picked[t.id] = true; }
            renderQueries();
        });
        return c;
    }

    function matches(r) {
        var tags = checkTags(r.subject);
        if (Object.keys(picked).length && !tags.some(function (t) { return picked[t]; })) { return false; }
        var q = qSearch.value.trim().toLowerCase();
        if (!q) { return true; }
        var hay = [r.name, r.subject, r.plugin, r.description].concat(tags, tags.map(function (t) { return TAG[t].label; })).join(' ').toLowerCase();
        return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    }

    // The options a check defines itself; the ones every check shares (marked as such
    // in their description) are folded away, as the web UI's help panel does.
    var COMMON = /Common option for all (filter )?(checks|commands)\./;
    function optionsPanel(r, args) {
        var box = el('div', { 'class': 'nscp-q-opts' }, [el('div', { 'class': 'nscp-muted', text: 'Loading options...' })]);
        call('help', { query: r.subject }).then(function (h) {
            box.textContent = '';
            var params = (h && h.parameters) || [];
            var own = params.filter(function (p) { return !COMMON.test(p.long_description || ''); });
            var common = params.filter(function (p) { return COMMON.test(p.long_description || ''); });
            function chip(p) {
                var b = el('button', { type: 'button', 'class': 'nscp-opt', title: (p.long_description || p.short_description || '').replace(COMMON, '').trim() },
                    [el('code', { text: p.name }), p.default_value ? el('span', { 'class': 'nscp-muted', text: ' = ' + p.default_value }) : null]);
                if (args) {
                    b.addEventListener('click', function () {
                        var line = p.name + '=' + (p.content_type === 'bool' ? '' : (p.default_value || ''));
                        args.value = (args.value && !/\n$/.test(args.value) ? args.value + '\n' : args.value) + line;
                        args.focus();
                    });
                } else { b.disabled = true; }
                return el('div', { 'class': 'nscp-opt-row' }, [b, el('span', { 'class': 'nscp-opt-desc', text: p.short_description || '' })]);
            }
            box.appendChild(el('div', { 'class': 'nscp-q-opts-title', text: (own.length ? 'Options of ' + r.subject : 'No options of its own') + (args ? ' (click to add)' : '') }));
            own.forEach(function (p) { box.appendChild(chip(p)); });
            if (common.length) {
                var more = el('div', { hidden: '' }, common.map(chip));
                var t = el('button', { type: 'button', 'class': 'nscp-linkbtn', text: 'Show ' + common.length + ' common options' });
                t.addEventListener('click', function () { more.hidden = !more.hidden; t.textContent = (more.hidden ? 'Show ' : 'Hide ') + common.length + ' common options'; });
                box.appendChild(t);
                box.appendChild(more);
            }
        }).catch(function (e) { box.textContent = ''; box.appendChild(el('div', { 'class': 'nscp-muted', text: 'No help: ' + e.message })); });
        return box;
    }

    function runPanel(r) {
        var panel = el('div', { 'class': 'nscp-q-panel' });
        var out = el('div', { 'class': 'nscp-result' });
        var args = null;
        if (admin) {
            args = el('textarea', { 'class': 'form-control input-sm', rows: '3',
                placeholder: r.alias ? 'Runs as configured. Arguments here, one per line, are added after the configured ones.' : 'One argument per line, e.g.\nwarn=load > 80\nshow-all' });
            var run = el('button', { type: 'button', 'class': 'btn btn-sm btn-primary' }, [sym('play_arrow'), document.createTextNode(' Run')]);
            run.addEventListener('click', function () {
                run.disabled = true;
                out.textContent = 'Running...';
                out.className = 'nscp-result';
                call('execute', { query: r.name, args: args.value }, true).then(function (res) {
                    var st = typeof res.result === 'number' ? (['OK', 'WARNING', 'CRITICAL', 'UNKNOWN'][res.result] || String(res.result))
                        : String(res.result === undefined ? '' : res.result).toUpperCase();
                    out.textContent = '';
                    out.className = 'nscp-result nscp-st-' + st.toLowerCase();
                    out.appendChild(el('div', { 'class': 'nscp-st', text: st }));
                    (res.lines || []).forEach(function (l) { out.appendChild(el('pre', { text: l.message })); });
                }).catch(function (e) { out.textContent = e.message; out.className = 'nscp-result nscp-error'; })
                  .then(function () { run.disabled = false; });
            });
            args.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { run.click(); } });
            panel.appendChild(el('div', { 'class': 'nscp-q-run' }, [args, run]));
            panel.appendChild(el('div', { 'class': 'nscp-muted nscp-hint', text: 'Ctrl+Enter runs it.' }));
            panel.appendChild(out);
        } else {
            panel.appendChild(el('div', { 'class': 'nscp-muted', text: 'Running a query needs a Nagios XI administrator.' }));
        }
        panel.appendChild(optionsPanel(r, args));
        return panel;
    }

    function queryRow(r) {
        var tags = checkTags(r.subject);
        var chev = sym('chevron_right', 'material-symbols-outlined nscp-log-chev');
        var head = el('div', { 'class': 'nscp-q-head', role: 'button', tabindex: '0', 'aria-expanded': 'false' }, [
            chev,
            sym(checkIcon(r.subject), 'material-symbols-outlined nscp-icon nscp-q-icon'),
            el('div', { 'class': 'nscp-q-main' }, [
                el('div', {}, [
                    el('strong', { text: r.name }),
                    r.experimental ? el('span', { 'class': 'nscp-badge', text: 'experimental' }) : null,
                    el('span', { 'class': 'nscp-q-plugin', text: r.alias ? '' : r.plugin })
                ]),
                el('div', { 'class': 'nscp-q-desc', text: r.alias ? '\u2192 ' + (r.description || '').replace(/^\s*Alias for:\s*/, '') : (r.description || r.title || '') })
            ]),
            el('div', { 'class': 'nscp-chips nscp-q-tags' }, tags.map(function (t) { return tagChip(TAG[t], undefined, true); }))
        ]);
        var row = el('div', { 'class': 'nscp-q-row' }, [head]);
        var panel = null;
        function flip() {
            if (window.getSelection && String(window.getSelection())) { return; }
            var open = !row.classList.contains('nscp-q-open');
            // One open at a time keeps the list scannable.
            if (open && openPanel && openPanel !== close) { openPanel(); }
            row.classList.toggle('nscp-q-open', open);
            head.setAttribute('aria-expanded', open ? 'true' : 'false');
            chev.textContent = open ? 'expand_more' : 'chevron_right';
            if (open) {
                if (!panel) { panel = runPanel(r); row.appendChild(panel); }
                panel.hidden = false;
                openPanel = close;
                var ta = panel.querySelector('textarea');
                if (ta) { ta.focus(); }
            } else if (panel) {
                panel.hidden = true;
                if (openPanel === close) { openPanel = null; }
            }
        }
        function close() { if (row.classList.contains('nscp-q-open')) { flip(); } }
        head.addEventListener('click', flip);
        head.addEventListener('keydown', function (ev) { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === head) { ev.preventDefault(); flip(); } });
        return row;
    }

    function renderQueries() {
        // Tags on offer: those the listed checks carry, in catalog order, with counts.
        qTags.textContent = '';
        CHECK_TAGS.forEach(function (t) {
            var n = qRows.filter(function (r) { return checkTags(r.subject).indexOf(t.id) >= 0; }).length;
            if (n) { qTags.appendChild(tagChip(t, n)); }
        });
        if (Object.keys(picked).length) {
            qTags.appendChild(el('button', { type: 'button', 'class': 'nscp-linkbtn', text: 'Clear', on: { click: function () { picked = {}; renderQueries(); } } }));
        }
        qList.textContent = '';
        openPanel = null;
        var hits = qRows.filter(matches);
        var aliases = hits.filter(function (r) { return r.alias; });
        var cmds = hits.filter(function (r) { return !r.alias; });
        if (aliases.length) {
            qList.appendChild(el('div', { 'class': 'nscp-group' }, [el('div', { 'class': 'nscp-group-title', text: 'Configured checks (' + aliases.length + ')' })].concat(aliases.map(queryRow))));
        }
        if (cmds.length) {
            qList.appendChild(el('div', { 'class': 'nscp-group' }, [el('div', { 'class': 'nscp-group-title', text: 'Commands (' + cmds.length + ')' })].concat(cmds.map(queryRow))));
        }
        if (!hits.length) { qList.appendChild(el('div', { 'class': 'nscp-muted', text: qRows.length ? 'No query matches.' : 'The agent lists no queries.' })); }
        var more = moreHint(hits.length);
        if (more) { qList.appendChild(more); }
    }

    // More queries come with more modules. The agent names a module's commands only
    // once it is loaded, except for the ones it suggests, so: suggested modules with
    // what they add, and for a search the unloaded modules whose name or description
    // matches it. Only categories that bring queries count.
    var QUERY_CATEGORIES = { check: 1, database: 1, container: 1, client: 1, script: 1 };
    var qMore = { mods: [], sugg: {} };
    function loadFromHint(m, button) {
        button.disabled = true;
        button.textContent = 'Loading...';
        call('toggle', { module: m.id || m.name, state: 'on' }, true)
            .then(afterToggle(m, true))
            .then(function () { loaded.modules = false; loadQueries(); })
            .catch(function (e) { alert(e.message); button.disabled = false; button.textContent = 'Load'; });
    }
    function browseModules() {
        if (!admin) { showTab('modules', true); return; }
        // The popup lists the modules section's data; fetch it if that section never loaded.
        if (loaded.modules && allModules.length) { openPicker(); return; }
        loaded.modules = true;
        loadModules().then(function () { if (allModules.length) { openPicker(); } });
    }
    function moreRow(m, adds) {
        return el('div', { 'class': 'nscp-more-row' }, [
            icon(m),
            el('div', { 'class': 'nscp-more-main' }, [
                el('strong', { text: m.name }),
                qMore.sugg[m.name] ? el('span', { 'class': 'nscp-badge nscp-badge-sug', text: 'suggested' }) : null,
                el('div', { 'class': 'nscp-mod-desc', text: adds ? 'Adds ' + adds.join(', ') : (m.description || '') })
            ]),
            admin ? el('button', { type: 'button', 'class': 'btn btn-xs btn-success', text: 'Load', on: { click: function (ev) { loadFromHint(m, ev.target); } } }) : null
        ]);
    }
    function moreHint(hitCount) {
        var mods = qMore.mods;
        if (!mods.length) { return null; }
        var q = qSearch.value.trim().toLowerCase();
        var rows = [];
        if (q) {
            var words = q.split(/\s+/);
            rows = mods.filter(function (m) {
                var adds = (qMore.sugg[m.name] && qMore.sugg[m.name].commands) || [];
                var hay = [m.name, m.description || ''].concat(adds).join(' ').toLowerCase();
                return words.every(function (w) { return hay.indexOf(w) >= 0; });
            });
            if (!rows.length && hitCount) { return null; }
        } else {
            rows = mods.filter(function (m) { return qMore.sugg[m.name]; });
        }
        var box = el('div', { 'class': 'nscp-more' }, [
            el('div', { 'class': 'nscp-more-title' }, [
                el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: 'extension' }),
                document.createTextNode(' ' + (q
                    ? (rows.length ? (hitCount ? 'Also in modules that are not loaded:' : 'Not loaded, but these modules may have it:') : 'No module that is not loaded matches either.')
                    : mods.length + ' more module' + (mods.length > 1 ? 's' : '') + ' with queries ' + (mods.length > 1 ? 'are' : 'is') + ' not loaded. Loading one adds its queries here.'))
            ])
        ]);
        rows.slice(0, 8).forEach(function (m) { box.appendChild(moreRow(m, qMore.sugg[m.name] && qMore.sugg[m.name].commands)); });
        if (rows.length > 8) { box.appendChild(el('div', { 'class': 'nscp-muted', text: 'and ' + (rows.length - 8) + ' more' })); }
        box.appendChild(el('button', { type: 'button', 'class': 'btn btn-sm btn-default nscp-more-browse', on: { click: browseModules } },
            [el('span', { 'class': 'material-symbols-outlined nscp-icon', 'aria-hidden': 'true', text: admin ? 'add' : 'extension' }),
             document.createTextNode(admin ? ' Browse modules' : ' See modules')]));
        return box;
    }

    function loadQueries() {
        status(queries, 'Loading...');
        Promise.all([call('queries'), call('aliases').catch(function () { return []; }),
            call('modules').catch(function () { return []; }), call('recommendations').catch(function () { return null; })]).then(function (r) {
            if (r[3]) { noteSuggestions(r[3]); }
            qMore.sugg = {};
            ((r[3] && r[3].recommendations) || []).forEach(function (x) { if (!x.loaded) { qMore.sugg[x.module] = x; } });
            qMore.mods = (r[2] || []).filter(function (m) { return !m.loaded && QUERY_CATEGORIES[categoryOf(m)]; })
                .sort(function (a, b) { return (qMore.sugg[b.name] ? 1 : 0) - (qMore.sugg[a.name] ? 1 : 0) || a.name.localeCompare(b.name); });
            var byName = function (a, b) { return a.name.localeCompare(b.name); };
            // A legacy alternative name ("Alternative name for: check_cpu") repeats a command.
            var cmds = (r[0] || []).filter(function (q) { return !/^check/.test(q.name) || /^check_/.test(q.name); })
                .map(function (q) { return Object.assign({}, q, { subject: q.name, alias: false }); });
            var aliases = (r[1] || []).filter(function (a) { return !/^\s*Alternative name for:/.test(a.description || ''); })
                .map(function (a) { return Object.assign({}, a, { subject: aliasTarget(a.description) || a.name, alias: true }); });
            qRows = aliases.sort(byName).concat(cmds.sort(byName));
            queries.textContent = '';
            queries.appendChild(qSearch);
            queries.appendChild(qTags);
            queries.appendChild(qList);
            renderQueries();
        }).catch(function (e) { status(queries, e.message, 'nscp-error'); });
    }
    qSearch.addEventListener('input', renderQueries);

    // --- settings --------------------------------------------------------------------
    var path = el('input', { type: 'text', 'class': 'form-control input-sm nscp-path', value: '/modules' });
    useTab('settings');
    var settings = section('Settings (read-only)', [path, btn('Show', function () { loadSettings(); })]);
    path.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { loadSettings(); } });
    function loadSettings() {
        status(settings, 'Loading...');
        call('settings', { path: path.value }).then(function (list) {
            var rows = (list || []).map(function (k) {
                return el('tr', {}, [el('td', {}, [el('code', { text: k.path })]), el('td', { text: k.key }), el('td', { text: k.value })]);
            });
            settings.textContent = '';
            settings.appendChild(rows.length ? table(['Path', 'Key', 'Value'], rows) : el('div', { 'class': 'nscp-muted', text: 'No keys under ' + path.value }));
            if (configNote) { settings.appendChild(el('div', { 'class': 'nscp-muted', text: configNote })); }
        }).catch(function (e) { status(settings, e.message, 'nscp-error'); });
    }

    // --- log -------------------------------------------------------------------------
    // One line per entry, cut to fit; click it to read all of it, click again to fold.
    useTab('log');
    var log = section('Log (newest first)', [btn('Refresh', function () { loadLog(); })]);
    function logRow(e) {
        var level = String(e.level || '').toLowerCase();
        var message = e.message || '';
        var firstLine = message.split(/\r?\n/)[0];
        var long = message.length > 140 || firstLine !== message;
        var chevron = el('span', { 'class': 'material-symbols-outlined nscp-log-chev', 'aria-hidden': 'true', text: long ? 'chevron_right' : '' });
        var head = el('div', { 'class': 'nscp-log-head' }, [
            chevron,
            el('span', { 'class': 'nscp-log-date', text: e.date }),
            el('span', { 'class': 'nscp-log-level', text: e.level }),
            el('span', { 'class': 'nscp-log-short', text: firstLine }),
            el('span', { 'class': 'nscp-log-src', text: (e.file || '').split(/[\\/]/).pop() + (e.line ? ':' + e.line : '') })
        ]);
        var row = el('div', { 'class': 'nscp-log-row nscp-log-' + level + (long ? ' nscp-log-long' : '') }, [head]);
        if (!long) { return row; }
        var full = el('div', { 'class': 'nscp-log-full', hidden: '' }, [el('pre', { text: message })]);
        row.appendChild(full);
        head.setAttribute('role', 'button');
        head.setAttribute('tabindex', '0');
        head.setAttribute('aria-expanded', 'false');
        function flip() {
            var open = full.hidden;
            full.hidden = !open;
            row.classList.toggle('nscp-log-open', open);
            head.setAttribute('aria-expanded', open ? 'true' : 'false');
            chevron.textContent = open ? 'expand_more' : 'chevron_right';
        }
        head.addEventListener('click', function () {
            // Selecting text in the line should not fold it.
            if (window.getSelection && String(window.getSelection())) { return; }
            flip();
        });
        head.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); flip(); } });
        return row;
    }
    function loadLog() {
        status(log, 'Loading...');
        call('logs').then(function (d) {
            var entries = d.entries || [];
            noteLog(entries);
            log.textContent = '';
            if (!entries.length) { log.appendChild(el('div', { 'class': 'nscp-muted', text: 'Empty' })); return; }
            log.appendChild(el('div', { 'class': 'nscp-log' }, entries.map(logRow)));
            log.appendChild(el('div', { 'class': 'nscp-muted nscp-hint', text: entries.length + ' of ' + d.count + ' entries; the agent keeps only recent ones.' }));
        }).catch(function (e) { status(log, e.message, 'nscp-error'); });
    }

    loaders.modules = loadModules;
    loaders.queries = loadQueries;
    loaders.settings = loadSettings;
    loaders.log = loadLog;
    var first = 'overview';
    try { first = localStorage.getItem('nscp.subtab') || first; } catch (e) { /* private mode */ }
    if (!panes[first]) { first = 'overview'; }
    showTab(first, false);
    refreshBadges();
})();
