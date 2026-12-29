# Changelog

## 0.7.0

First release on its own, moved out of a test lab.

- An NSClient++ tab on the host detail page of hosts with `_NSCP_WEB_URL`, with sub-tabs:
  - **Overview:** agent name, version, settings store, an at-a-glance summary and a configuration reload.
  - **Modules:** loaded modules grouped as in the NSClient++ web UI, with icons. Modules the agent suggests are marked, and ticking a module loads, enables and saves it. An *Add module* dialog lists every module.
  - **Queries:** search and tag filters with icons, each query's options, and running a query. Modules that would add more queries are offered for loading.
  - **Settings:** read-only, by path.
  - **Log:** newest first, one line per entry, click to expand.
- All agent traffic goes through the XI server (`api.php`), with XI's host permissions and session checks. Changes need an XI admin.
