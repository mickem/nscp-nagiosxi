<?php
//
// NSClient++ component: shared helpers for the host tab (nscp.inc.php) and the
// endpoint the tab's page calls (api.php).
//
// The agent's address comes from the host's custom variable _NSCP_WEB_URL, never from
// the browser, so the endpoint can reach only machines XI already monitors, and only
// those whose host definition names a REST API.
//

if (!function_exists('nscp_component_config')) {

    define('NSCP_COMPONENT_VERSION', '0.7.0');
    // The agents' REST API login (see examples/nscp-component.ini). Keep it readable
    // by the web server only: root:apache (or root:www-data) 0640.
    define('NSCP_COMPONENT_CONFIG', '/usr/local/nagiosxi/etc/nscp-component.ini');

    // The settings file as name => value, or false when it cannot be read. Not
    // parse_ini_file: that cuts an unquoted password at a ";" without a word. The
    // password is everything after the "=", or what is between the quotes around it.
    function nscp_component_read_ini($file)
    {
        $lines = @file($file, FILE_IGNORE_NEW_LINES);
        if ($lines === false) {
            return false;
        }
        $out = array();
        foreach ($lines as $line) {
            if (!preg_match('/^\s*([A-Za-z_]+)\s*=\s*(.*?)\s*$/', $line, $m)) {
                continue;   // a comment, a [section] or an empty line
            }
            $name = strtolower($m[1]);
            $value = $m[2];
            if (preg_match('/^(["\'])(.*)\1(\s*;.*)?$/', $value, $q)) {
                $value = $q[2];
            } elseif ($name !== 'password') {
                $value = trim(preg_replace('/;.*$/', '', $value));
            }
            $out[$name] = $value;
        }
        return $out;
    }

    // user, password, verify_tls (0/1, or no/yes, off/on, false/true), timeout (seconds).
    function nscp_component_config()
    {
        static $cfg = null;
        if ($cfg === null) {
            $read = nscp_component_read_ini(NSCP_COMPONENT_CONFIG);
            // A value that is neither yes nor no counts as yes: a typo must not turn the
            // certificate check off.
            $verify = filter_var(grab_array_var($read ?: array(), 'verify_tls', '0'), FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            $cfg = array(
                'user'       => grab_array_var($read ?: array(), 'user', 'admin'),
                'password'   => grab_array_var($read ?: array(), 'password', ''),
                'verify_tls' => $verify !== false,
                'timeout'    => (int) grab_array_var($read ?: array(), 'timeout', '15'),
                'loaded'     => $read !== false,
            );
        }
        return $cfg;
    }

    // A host custom variable by name (without the leading _, any case), or "".
    function nscp_component_host_var($hostname, $wanted)
    {
        if ($hostname === null || $hostname === '') {
            return '';
        }
        $x = get_xml_custom_host_variable_status(array('host_name' => $hostname));
        if (!$x || !isset($x->customhostvarstatus->customvars->customvar)) {
            return '';
        }
        foreach ($x->customhostvarstatus->customvars->customvar as $cv) {
            if (strtoupper(ltrim((string) $cv->name, '_')) === strtoupper($wanted)) {
                return trim((string) $cv->value);
            }
        }
        return '';
    }

    // The host's _NSCP_WEB_URL, or "" when it has none or it is not a plain
    // https://host[:port] address. Not http: every request carries the agents' login.
    function nscp_component_web_url($hostname)
    {
        $url = rtrim(nscp_component_host_var($hostname, 'NSCP_WEB_URL'), '/');
        return preg_match('#^https://[A-Za-z0-9.\-]+(:[0-9]{1,5})?$#Di', $url) ? $url : '';
    }

    // The host's _NSCP_CONFIG_NOTE: whoever manages the agent's configuration says
    // here what happens to a change made from XI. The component only shows it; with
    // none it claims nothing about who owns the configuration.
    function nscp_component_config_note($hostname)
    {
        return nscp_component_host_var($hostname, 'NSCP_CONFIG_NOTE');
    }

    // One request to the agent's REST API. $path starts with /api/. Returns
    // array(status, decoded body or raw text, headers, curl error).
    function nscp_component_request($base, $method, $path, $query = array(), $body = null)
    {
        $cfg = nscp_component_config();
        $url = $base . $path;
        if (!empty($query)) {
            $url .= '?' . $query;
        }
        $headers = array();
        $ch = curl_init($url);
        $opts = array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_HTTPAUTH       => CURLAUTH_BASIC,
            CURLOPT_USERPWD        => $cfg['user'] . ':' . $cfg['password'],
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT        => $cfg['timeout'],
            // NSClient++ generates a self-signed certificate unless given one, so checking
            // it is opt-in (verify_tls = 1, with the CA in the system trust store).
            CURLOPT_SSL_VERIFYPEER => $cfg['verify_tls'],
            CURLOPT_SSL_VERIFYHOST => $cfg['verify_tls'] ? 2 : 0,
            CURLOPT_PROTOCOLS      => CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HTTPHEADER     => array('Accept: application/json', 'Content-Type: application/json'),
            CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$headers) {
                $p = strpos($line, ':');
                if ($p !== false) {
                    $headers[strtolower(trim(substr($line, 0, $p)))] = trim(substr($line, $p + 1));
                }
                return strlen($line);
            },
        );
        if ($body !== null) {
            $opts[CURLOPT_POSTFIELDS] = json_encode($body);
        }
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $err = $raw === false ? curl_error($ch) : '';
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        $data = null;
        if ($raw !== false && $raw !== '') {
            $data = json_decode($raw, true, 512, JSON_INVALID_UTF8_SUBSTITUTE);
            if ($data === null && json_last_error() !== JSON_ERROR_NONE) {
                $data = $raw;
            }
        }
        return array($status, $data, $headers, $err);
    }
}
