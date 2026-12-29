# NSClient++ component for Nagios XI

Adds an **NSClient++** tab to the host detail page in Nagios XI. From the tab you manage the
[NSClient++](https://nsclient.org) agent on that host over its REST API. NCPA's configuration wizard
sets a host up once; this tab stays there for the life of the host:

- **Overview:** the agent's name, version and settings store, a summary of the other tabs, and a
  configuration reload.
- **Modules:** loaded modules grouped as in the NSClient++ web UI. Modules the agent suggests for
  this machine are marked. A tick loads, enables and saves a module. *Add module* lists all of them.
  `WEBServer` cannot be unloaded here, since the tab reaches the agent through it.
- **Queries:** every check the agent offers, with search, tag filters and each check's options. You
  can run a check, and the tab offers modules that would add more checks.
- **Settings:** the agent's settings, read-only, with secrets masked by the agent.
- **Log:** the agent's log, newest first.

The browser never talks to the agent. Every request goes through the XI server (`nscp/api.php`), which
checks the XI session, the user's permission for the host and, for changes, XI's CSRF token. Only the
XI server needs to reach the agents.

| Who | Can |
|---|---|
| XI users who may see the host | Use every read-only part of the tab |
| XI admins | Also run checks, tick modules and reload the agent |

## Requirements

- Nagios XI with PHP's curl extension. Developed and tested on Nagios XI 2026R2.1.1.
- NSClient++ with the `WEBServer` module, reachable from the XI server on its port (8443 by default).
  Tested with NSClient++ 0.30.1.

## Install

1. Download `nscp-<version>.zip` from the
   [latest release](https://github.com/mickem/nscp-nagiosxi/releases/latest). Don't unpack it, and
   don't use GitHub's *Source code* archives: XI cannot install those.
2. In Nagios XI: **Admin → Manage Components → Browse → Upload & Install**, and pick `nscp-<version>.zip`.
3. Write the agents' login to `/usr/local/nagiosxi/etc/nscp-component.ini` on the XI server. Start
   from the example, which is also in the release:

   ```sh
   curl -fLO https://github.com/mickem/nscp-nagiosxi/releases/latest/download/nscp-component.ini
   sudo install -o root -g apache -m 0640 nscp-component.ini /usr/local/nagiosxi/etc/nscp-component.ini
   sudo vi /usr/local/nagiosxi/etc/nscp-component.ini
   ```

   On Debian and Ubuntu the web server's group is `www-data`, not `apache`.
4. Give each NSClient++ host the custom variable `_NSCP_WEB_URL`, for example
   `https://web01.example.com:8443`. Set it on the host or on a host template, in the CCM under
   *Custom Variables*, or in a config file as in [`examples/host.cfg`](examples/host.cfg). Apply the
   configuration.

The tab then shows on those hosts. Hosts without `_NSCP_WEB_URL`, or with one that is not an
`https://` address, look as before.

## Set up the agent

Each agent needs a REST API user with the password from `nscp-component.ini`. A host that Nagios
polls over NCPA already shares a secret with XI, its NCPA token, so the simplest setup makes the
token that password: XI needs no new secret per agent.

### With `nscp ncpa install --web-user` (NSClient++ releases after 0.30)

```sh
nscp ncpa install --token <the NCPA token> --allowed-hosts <XI server> --web-user nagiosxi
```

This enables `WEBServer` and adds the user `nagiosxi`, whose password is the token. Its role reads the
agent and runs checks without arguments. Add `--web-allow-changes` to also allow:

- arguments to checks
- loading, unloading, enabling and disabling modules
- saving the settings

When you rotate the token, run `nscp ncpa token --set <new token> --web-user nagiosxi` so the user
follows. The
[NCPA scenario](https://nsclient.org/scenarios/ncpa/#a-rest-api-user-that-logs-in-with-the-token)
in the NSClient++ documentation has the details.

### By hand (any version with the REST API)

```sh
nscp web add-role --role nagiosxi --grant public,login.get,info.get,info.get.version,modules.list,modules.get,settings.get,logs.list,discovery.run,queries.list,queries.get,queries.execute.noargs,aliases.list
nscp web add-user --user nagiosxi --role nagiosxi --password <the NCPA token>
nscp settings --path /modules --key WEBServer --set enabled
```

For changes, append `,queries.execute,modules,modules.load,modules.unload,modules.enable,modules.disable,settings.save`
to the grants. Then restart NSClient++, and allow TCP 8443 from the XI server.

Agents before the release that adds `settings.save` cannot save for this role. On those agents a
ticked module is loaded but not written to `nsclient.ini`, and the tab says so. Don't solve that by
granting `settings.put`: it lets the login rewrite any setting, users and roles included, which makes
the password an administrator password for the agent.

### Who owns `nsclient.ini`

If a configuration tool (Ansible, Puppet, Group Policy) writes `nsclient.ini`, a change made from the
tab is reverted at the tool's next run. Tell XI users so with the host variable `_NSCP_CONFIG_NOTE`.
Its text is shown wherever modules are changed.

## Security

- The login in `nscp-component.ini` is shared by all agents. It can do what the agent's role allows,
  for anyone who can read that file. With the NCPA token as the password, anyone who can read the
  token in XI's configuration can do the same.
- `verify_tls = 0` (the default) accepts any certificate, because NSClient++ generates a self-signed
  one. To have XI check who it talks to, give the agents certificates from your CA, add the CA to the
  XI server's trust store and set `verify_tls = 1`.
- The agent URL is taken only from the host's `_NSCP_WEB_URL`, never from the request. It must be
  `https://host:port` with nothing after the port.

## Development

```sh
./build.sh                 # lints the PHP (if php is installed) and the JS, writes dist/nscp-<version>.zip
```

GitHub Actions ([`build.yml`](.github/workflows/build.yml)) checks and builds every pull request and
every push to `main`. To try such a build, download the `nscp-component` artifact from the workflow run
(this needs a GitHub login) and unpack it once: the `nscp-<version>.zip` inside is the file to upload to XI.

To release:

1. Bump `NSCP_COMPONENT_VERSION` in `nscp/nscp-lib.php`. XI shows it, and the browser uses it to reload
   the script and stylesheet.
2. Add a `## <version>` section to [`CHANGELOG.md`](CHANGELOG.md). It becomes the release notes.
3. Once that is on `main`, tag it: `git tag v<version> && git push origin v<version>`. The workflow
   publishes the release, and fails if the tag, the version and the changelog disagree.

During development, copy `nscp/` over `/usr/local/nagiosxi/html/includes/components/nscp/` on a test
XI (owner `nagios:nagios`) instead of uploading a zip each time.
