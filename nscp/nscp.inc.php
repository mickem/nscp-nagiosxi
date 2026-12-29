<?php
//
// NSClient++ component for Nagios XI.
//
// Adds an "NSClient++" tab to the host detail page of every host whose definition has
// the custom variable _NSCP_WEB_URL (https://<machine>:8443). The tab talks to that
// agent's REST API through api.php: agent version, modules (load/unload), queries
// (run one), log, settings (read-only) and a configuration reload. A host's
// _NSCP_CONFIG_NOTE, if any, is shown where modules are changed.
//
// The agents' login is in /usr/local/nagiosxi/etc/nscp-component.ini; see README.md.
//

require_once(dirname(__FILE__) . '/../componenthelper.inc.php');
require_once(dirname(__FILE__) . '/nscp-lib.php');

$nscp_component_name = "nscp";
nscp_component_init();

function nscp_component_init()
{
    global $nscp_component_name;

    $args = array(
        COMPONENT_NAME             => $nscp_component_name,
        COMPONENT_AUTHOR           => "Michael Medin",
        COMPONENT_DESCRIPTION      => _("Adds an NSClient++ tab to host details: agent version, modules, queries, log and settings, over the agent's REST API (hosts with the custom variable _NSCP_WEB_URL)."),
        COMPONENT_TITLE            => _("NSClient++"),
        COMPONENT_VERSION          => NSCP_COMPONENT_VERSION,
        COMPONENT_REQUIRES_VERSION => 60100,
    );
    register_component($nscp_component_name, $args);

    if (function_exists('get_product_release') && get_product_release() >= 60100) {
        register_callback(CALLBACK_HOST_TABS_INIT, 'nscp_component_addtab');
    }
}

function nscp_component_addtab($cbtype, &$cbdata)
{
    $hostname = grab_array_var($cbdata, "host");
    if (!is_authorized_for_host(0, $hostname)) {
        return;
    }
    $url = nscp_component_web_url($hostname);
    if ($url === '') {
        return;
    }

    $base = get_component_url_base("nscp");
    $v = urlencode(NSCP_COMPONENT_VERSION);
    $admin = is_admin() ? '1' : '0';

    $content = '<link rel="stylesheet" href="' . $base . '/nscp.css?v=' . $v . '">'
        . '<div class="nscp-tab" id="nscp-tab"'
        . ' data-host="' . encode_form_val($hostname) . '"'
        . ' data-api="' . $base . '/api.php"'
        . ' data-nsp="' . encode_form_val(get_nagios_session_protector_id()) . '"'
        . ' data-admin="' . $admin . '"'
        . ' data-config-note="' . encode_form_val(nscp_component_config_note($hostname)) . '">'
        . '<div class="infotable_title">' . _('NSClient++') . ' <span class="nscp-url">' . encode_form_val($url) . '</span></div>'
        . '<div class="nscp-loading">' . _('Loading...') . '</div>'
        . '</div>'
        . '<script src="' . $base . '/nscp.js?v=' . $v . '"></script>';

    $cbdata["tabs"][] = array(
        "id"      => "nscp",
        "title"   => _("NSClient++"),
        "content" => $content,
        "icon"    => is_neptune() ? '  ' : '<i class="material-symbols-outlined md-18 md-300 md-middle">memory</i>',
    );
}
