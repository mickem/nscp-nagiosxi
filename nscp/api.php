<?php
//
// NSClient++ component: the endpoint the host tab calls. A fixed set of operations,
// each mapped to one REST API call on the host's agent; no path or address is taken
// from the request.
//
//   GET  op=info|status|modules|recommendations|queries|aliases|help|logs|settings
//                                                any user who may see the host
//   POST op=toggle|execute|reload                XI admins, with the session protector
//
// Answers {"ok": bool, "status": <agent HTTP status>, "data": ..., "error": "..."}.
//

require_once(dirname(__FILE__) . '/../../common.inc.php');
require_once(dirname(__FILE__) . '/nscp-lib.php');

init_session(false, false);
grab_request_vars();
check_prereqs(false);
check_authentication(false);

header('Content-Type: application/json');
header('Cache-Control: no-store');

function nscp_out($ok, $status, $data = null, $error = '', $http = 200)
{
    http_response_code($http);
    // Text from an agent may not be valid UTF-8: replace what is not, or nothing is sent.
    echo json_encode(array('ok' => $ok, 'status' => $status, 'data' => $data, 'error' => $error), JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
$op = grab_request_var('op', '');
$hostname = grab_request_var('host', '');

$read_ops = array('info', 'status', 'modules', 'recommendations', 'queries', 'aliases', 'help', 'logs', 'settings');
$write_ops = array('toggle', 'execute', 'reload');

if (in_array($op, $write_ops, true)) {
    if ($method !== 'POST') {
        nscp_out(false, 0, null, 'POST required', 405);
    }
    check_nagios_session_protector();
    if (!is_admin()) {
        nscp_out(false, 0, null, _('Only administrators can change an agent'), 403);
    }
} elseif (!in_array($op, $read_ops, true)) {
    nscp_out(false, 0, null, 'unknown op', 400);
}

if (!is_authorized_for_host(0, $hostname)) {
    nscp_out(false, 0, null, _('Not authorized for this host'), 403);
}
$base = nscp_component_web_url($hostname);
if ($base === '') {
    nscp_out(false, 0, null, _('The host has no usable _NSCP_WEB_URL'), 404);
}
$cfg = nscp_component_config();
if (!$cfg['loaded'] || $cfg['password'] === '') {
    nscp_out(false, 0, null, 'Missing ' . NSCP_COMPONENT_CONFIG, 500);
}

// Not only dots: curl resolves "." and ".." in a path, which would name another call.
$name_re = '/^(?!\.+$)[A-Za-z0-9_.\-]{1,128}$/D';

switch ($op) {
    case 'info':
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/info');
        break;

    case 'status':
        // Where the agent keeps its settings (context: ini:///..., registry://...).
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/settings/status');
        break;

    case 'modules':
        // v2: its metadata carries the module's category, which the tab groups by.
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v2/modules', 'all=true');
        break;

    case 'recommendations':
        // What the agent's discovery suggests loading here (presence probes plus the
        // baseline). Only API v2 has it.
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v2/discovery/recommendations');
        break;

    case 'queries':
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v2/queries');
        break;

    case 'aliases':
        // The configured aliases (external scripts), and the legacy names modules add.
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v2/aliases');
        break;

    case 'help':
        // A check's options and filter keywords, with their defaults.
        $query = grab_request_var('query', '');
        if (!preg_match($name_re, $query)) {
            nscp_out(false, 0, null, 'invalid query name', 400);
        }
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v2/queries/' . rawurlencode($query) . '/help');
        break;

    case 'logs':
        // The log is oldest first: ask once for the count, then for its last page,
        // and the one before when the last is not full.
        $per = 50;
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/logs', 'per_page=2&page=1');
        if ($s === 200) {
            $count = (int) grab_array_var($h, 'x-pagination-count', '0');
            $page = max(1, (int) ceil($count / $per));
            list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/logs', 'per_page=' . $per . '&page=' . $page);
            if ($s === 200 && is_array($d) && $page > 1 && count($d) < $per) {
                list($s, $before, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/logs', 'per_page=' . $per . '&page=' . ($page - 1));
                if ($s === 200 && is_array($before)) {
                    $d = array_slice(array_merge($before, $d), -$per);
                } else {
                    $d = $before;   // the error, reported below
                }
            }
            if ($s === 200 && is_array($d)) {
                $d = array('count' => $count, 'entries' => array_reverse($d));
            }
        }
        break;

    case 'settings':
        // A settings path such as /settings/external scripts/alias. The agent masks keys
        // it registers as sensitive.
        $path = grab_request_var('path', '/');
        if (!preg_match('#^/[A-Za-z0-9 _.\-/]{0,255}$#D', $path) || strpos($path, '..') !== false) {
            nscp_out(false, 0, null, 'invalid settings path', 400);
        }
        // NSClient++ 0.30.1 does not percent-decode the request path, so a section with
        // a space (/settings/external scripts/...) cannot be named. Reads are recursive:
        // ask for the deepest parent without a space and keep what lies under $path.
        $path = rtrim($path, '/');
        $ask = $path;
        if (strpos($ask, ' ') !== false) {
            $ask = substr($ask, 0, strrpos(substr($ask, 0, strpos($ask, ' ')), '/'));
        }
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/settings' . ($ask === '' ? '/' : $ask));
        if ($s === 200 && is_array($d) && $ask !== $path) {
            $d = array_values(array_filter($d, function ($k) use ($path) {
                $p = isset($k['path']) ? $k['path'] : '';
                return $p === $path || strpos($p, $path . '/') === 0;
            }));
        }
        break;

    case 'toggle':
        // Ticked means loaded and enabled. On: load, enable (/modules/<name> = enabled
        // in the agent's settings), save. Off: unload, disable, save. Whether something
        // else later rewrites the agent's settings is for the host's _NSCP_CONFIG_NOTE to
        // say. Stops at the first step that fails and says which.
        $module = grab_request_var('module', '');
        if (!preg_match($name_re, $module)) {
            nscp_out(false, 0, null, 'invalid module name', 400);
        }
        $on = grab_request_var('state', '') === 'on';
        if (!$on && strcasecmp($module, 'WEBServer') === 0) {
            nscp_out(false, 0, null, _('WEBServer serves the REST API this tab uses, so it can only be unloaded on the agent itself'), 400);
        }
        $m = '/api/v1/modules/' . rawurlencode($module) . '/commands/';
        $steps = $on ? array('load', 'enable', 'save') : array('unload', 'disable', 'save');
        $done = array();
        $warning = '';
        foreach ($steps as $step) {
            if ($step === 'save') {
                list($s, $d, $h, $e) = nscp_component_request($base, 'POST', '/api/v1/settings/command', array(), array('command' => 'save'));
            } else {
                // The agent's API uses GET for these commands.
                list($s, $d, $h, $e) = nscp_component_request($base, 'GET', $m . $step);
            }
            if ($e !== '' || $s < 200 || $s >= 300) {
                $why = $e !== '' ? $e : (is_string($d) ? $d : (is_array($d) && isset($d['message']) ? $d['message'] : 'HTTP ' . $s));
                if ($step === 'save') {
                    // The module is loaded (or unloaded) and its /modules key set, only not
                    // written to disk: the agent cannot write its nsclient.ini (on Linux it
                    // runs as nsclient and the file is often root's), or the login lacks the
                    // grant to save. A partial success, said as such.
                    $warning = $why;
                    break;
                }
                nscp_out(false, $s, array('done' => $done), $step . ' ' . $module . ' failed: ' . $why);
            }
            $done[] = $step;
        }
        $d = array('done' => $done, 'saved' => $warning === '', 'warning' => $warning);
        $s = 200;
        break;

    case 'execute':
        $query = grab_request_var('query', '');
        if (!preg_match($name_re, $query)) {
            nscp_out(false, 0, null, 'invalid query name', 400);
        }
        // One argument per line: key=value, or a bare word. Sent as the query string,
        // which the agent turns back into the command's arguments.
        $parts = array();
        foreach (preg_split('/\r?\n/', (string) grab_request_var('args', '')) as $line) {
            $line = trim($line);
            if ($line === '') {
                continue;
            }
            $eq = strpos($line, '=');
            $parts[] = $eq === false ? rawurlencode($line)
                : rawurlencode(substr($line, 0, $eq)) . '=' . rawurlencode(substr($line, $eq + 1));
        }
        list($s, $d, $h, $e) = nscp_component_request($base, 'GET', '/api/v1/queries/' . rawurlencode($query) . '/commands/execute', implode('&', $parts));
        break;

    case 'reload':
        list($s, $d, $h, $e) = nscp_component_request($base, 'POST', '/api/v1/settings/command', array(), array('command' => 'reload'));
        break;
}

if ($e !== '') {
    nscp_out(false, 0, null, 'Agent unreachable: ' . $e, 502);
}
$ok = $s >= 200 && $s < 300;
$err = '';
if (!$ok) {
    $err = is_string($d) ? $d : (is_array($d) && isset($d['message']) ? $d['message'] : 'HTTP ' . $s);
}
nscp_out($ok, $s, $ok ? $d : null, $err);
