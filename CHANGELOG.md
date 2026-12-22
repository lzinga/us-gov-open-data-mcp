# Changelog

Release notes for each version are on the [GitHub releases page](https://github.com/lzinga/us-gov-open-data-mcp/releases).
This file lists what upgrading requires.

## Unreleased

## 2026.12.22 (2026-12-22)

### Changed behavior

- **`epa_facilities` returns only major facilities by default.** `major_only` (default `true`) was silently ignored
  before, so results included minor facilities too. Pass `major_only: false` for all facilities.
- **`epa_enforcement` filters by state.** The `state` filter was ignored before, so results came from every state.
  Cases are now sorted by settlement date, newest first.
- **`sec_concept_across_companies` checks each row against the company's own reports** (#51). SEC frames use each
  company's most recently filed value, which is often a proxy statement's pay-versus-performance table, sometimes
  1,000x off. Values from proxies and 10-K/As are replaced by the company's 10-K/10-Q value before ranking. New
  columns: `form` (where the value comes from), `check` (`filed`, `confirmed`, `corrected`, `disputed` or
  `unverified`), `frameValue`, `frameForm` and `note`. `disputed` means another of the company's own reports is exactly
  1,000x off or has the opposite sign (#55, e.g. a 10-Q that left out the minus sign of a loss); the value is kept as
  filed. One extra request per row; `check_sources: false` turns it off.
- `sec_company_concept` lists each value's form, and notes values that another filing reports with only the scale or
  sign changed, so an XBRL correction isn't mistaken for a restatement (#57).
- `sec_company_concept` reads the company-facts file when SEC's company-concept endpoint returns no values (e.g.
  HDFC Bank), instead of failing.
- **NREL requests go to `developer.nlr.gov`**, because the old NREL API domain was retired. Existing `NREL_API_KEY`
  keys keep working; if you restrict outbound traffic, allow the new host.
- `census_place_profile` defaults to the newest ACS 5-year release the Census API actually serves. In December it
  used to switch to a release that wasn't published yet and fail with HTTP 404. An explicit `year` is unchanged.
- FDA searches with date ranges (`[20240101+TO+20241231]`) work; the `+` outside quoted phrases is sent as a space.
- `fred_release_calendar` explains an empty schedule for one release (FRED may not have the next year's dates yet)
  and suggests `start_date`.
- **The server instructions start with what matters most.** Some clients keep only the first 4,096 characters, which
  used to be details about BEA and BLS. They now open with the list of sources, the analysis rules and the code-mode
  guide; the routing table and per-source details follow.
- SEC searches retry when SEC's search has an internal error, and report it as an outage if it lasts. It answers those
  with HTTP 200, so a company or its filings used to come back as not found, and stay that way for 30 minutes.
- Identical requests made at the same time share one API call.
- When a provider's firewall answers with an "Access Denied" web page (EIA does this to some cloud and CI networks,
  #59), the error says so instead of showing HTML. API keys that an API repeats in an error message are removed.
- Over `--transport httpStream`, a tool call that runs longer than 20 seconds gets a debug-level
  `notifications/message` keepalive every 20 seconds, so proxies with idle timeouts (e.g. AWS ALB, 60s) don't drop it.
- Built on fastmcp 4. Calls naming an unknown tool, prompt or resource get the standard JSON-RPC "invalid params"
  error (-32602), and the server honours the log level a client sets.
- The package no longer ships source maps (`.js.map`, `.d.ts.map`); they pointed to source files the package
  doesn't include. It is 445 files and 2.2 MB unpacked, down from 887 files and 3.6 MB.
- Security: dependency upgrades clear every `npm audit` finding, including advisories in the MCP SDK, express,
  hono and undici that affected the HTTP transport.

### New

- Geo module (Census Geocoder and TIGERweb, no API key): `geo_locate` (street address), `geo_point`
  (coordinates), `geo_zip` and `geo_counties`, returning the FIPS codes and coordinates other modules need.
- eCFR module (Code of Federal Regulations, no API key, #47): `ecfr_search` and `ecfr_section` find and read the
  regulations in force, or as they were on a past date (back to 2017), by citation such as `14 CFR 107.51`.
  `ecfr_structure` browses a title or part, `ecfr_versions` lists amendments, and `ecfr_titles` and `ecfr_agencies`
  look up titles and who writes them. Tables, exponents and subscripts survive the conversion to text.
- `hometown_report` prompt: from an address or ZIP code to demographics, environment, disasters, housing and
  representation.

### Contributors

Thanks to [@richardadonnell](https://github.com/richardadonnell) (EPA filters, #38; NREL host, #39),
[@chenyangsu](https://github.com/chenyangsu) (FDA date ranges, #44) and
[@ImmortalWhiteIsBack](https://github.com/ImmortalWhiteIsBack) (SDK documentation fixes, #48 and #49), and to
[@viftode4](https://github.com/viftode4) for reporting the SEC scale and sign errors with data (#51, #55, #57).

## 2026.10.8 (2026-10-08)

### Breaking changes

- **Node.js 22 or later is required.** Node 18 and 20 are no longer supported (Node 20 reached end of life in April 2026).
- **HTTP transport off loopback needs a token.** Serving `--transport httpStream` on a non-loopback address
  (including the Docker image, which binds `0.0.0.0`) now requires `MCP_AUTH_TOKEN`; clients send
  `Authorization: Bearer <token>`. `MCP_ALLOW_INSECURE_HTTP=1` restores the old behavior. stdio and the default
  `127.0.0.1` binding are unchanged.
- **Treasury tools are prefixed.** `list_datasets`, `search_datasets`, `get_endpoint_fields` and
  `query_fiscal_data` are now `treasury_list_datasets`, `treasury_search_datasets`, `treasury_get_endpoint_fields`
  and `treasury_query_fiscal_data`. The old names still work for one release, marked deprecated.
- **Importing the package root no longer starts the server.** `import "us-gov-open-data-mcp"` now returns the SDK
  (the same as `us-gov-open-data-mcp/sdk`). Run the server with `npx us-gov-open-data-mcp` or import
  `us-gov-open-data-mcp/server`.
- **Unknown module names are an error.** A typo in `--modules` / `MODULES` used to be ignored silently; the server now
  exits with the list of valid names.
- **`cdc_drug_overdose` returns current data by default.** It returns CDC's provisional overdose death counts by
  drug; pass `source: "historical"` for the old dataset of final death rates (1999–2016).
- **`usa_spending_by_award` without `award_type` searches contracts.** Before, that call always failed with HTTP 422.

### Changed behavior

- Tool results larger than 150,000 bytes are trimmed to fit, and stay valid JSON with a `truncatedToFit` note.
  Set `MAX_RESPONSE_BYTES` to change the limit, or `0` to turn it off. `code_mode` still sees the full result.
- Every result lists the upstream requests behind it in `meta.sources` (URLs without API keys).
- The instructions no longer list every tool name; clients get tool names from `tools/list`.
- The disk cache stores one file per response, is capped at 250 MB, and never contains API keys. Cache files from
  earlier versions are deleted on first use.
- `SEC_CONTACT_EMAIL` and `NWS_USER_AGENT` values copied unchanged from `.env.example` are ignored instead of being
  sent to SEC and NWS.
- Congress bill summaries are plain text instead of the CRS summary HTML, and HTML is converted to text the same
  strict way everywhere (markup revealed by decoding entities is removed too).
- The Docker image runs as a non-root user and has a health check.
- `fema_query` reads each OpenFEMA dataset at its current version. NFIP claims and policies and HMGP summaries now come
  from OpenFEMA v3 (the v2 datasets are retired on 2026-10-15).

### New

- Tools: `census_place_profile`, `eia_browse`, `eia_query`, `fema_nfip_claims`, `fred_release_calendar`,
  `sec_insider_filings`, `usa_award_detail`.
- Discovery mode (`--tool-mode discovery`): four tools instead of 350, with `find_tools` and `call_tool`.
- Module selection by domain (`--domains economy,health`) and `--hide-unconfigured`.
- Each module's reference tables as MCP resources: `govdata://{module}/reference`.
- States can be given as names, USPS codes or FIPS codes in the CDC, Census, EIA, EPA AQS, FEMA and HUD tools.
- `fred_series_data` takes `units` (e.g. `pc1`, percent change from a year ago) and `frequency` with
  `aggregation_method`; `bls_series_data` builds LAUS and OEWS series IDs from states, counties and occupations;
  `sec_*` tools accept tickers and company names; `lobbying_search` has lda.gov's filing filters.
- `noaa_climate_data` works without `NOAA_API_KEY` for station queries.
- Two module prompts that cross-cutting prompts of the same name had hidden are now listed, as
  `quick_fiscal_snapshot` (Treasury only) and `nations_report_card` (NAEP only).
- Releases are listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as
  `io.github.lzinga/us-gov-open-data-mcp`.
