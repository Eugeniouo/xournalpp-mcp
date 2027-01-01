# AI Catalog

The [public catalog](https://raw.githubusercontent.com/Eugeniouo/xournalpp-mcp/main/ai-catalog.json) uses [AI Catalog RC 0.9](https://ai-catalog.io/spec/). Its entry uses the project URL as a stable identifier across releases and links to the repository's MCP Registry manifest. The manifest supplies the release version, MCPB download and checksum for local STDIO.

The specification allows a direct catalog URL. GitHub Raw serves these JSON files as `text/plain; charset=utf-8`. The entry's `application/mcp-server+json` type describes the referenced manifest and is documented in [PulseMCP's REST output](https://www.pulsemcp.com/api/docs#entry). The REST output's `1.0` version does not establish ingestion support. Acceptance of this catalog URL and media type by PulseMCP remains unverified.

## Verify the public discovery path

Run this after merge with Bash, curl, jq and sha256sum. Set `CATALOG_REF` to the PR commit SHA to check a public candidate before merge.

```bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
raw=https://raw.githubusercontent.com/Eugeniouo/xournalpp-mcp
project=https://github.com/Eugeniouo/xournalpp-mcp
curl -fsSL -w 'Catalog HTTP %{http_code} (%{content_type})\n' \
  "$raw/${CATALOG_REF:-main}/ai-catalog.json" -o "$tmp/catalog.json"
manifest=$(jq -er --arg project "$project" --arg manifest "$raw/main/server.json" '
  select(.specVersion == "0.9" and (.entries | length) == 1)
  | .entries[0]
  | select(.identifier == $project and .type == "application/mcp-server+json"
           and .url == $manifest and (has("data") | not))
  | .url
' "$tmp/catalog.json")
curl -fsSL -w 'Manifest HTTP %{http_code} (%{content_type})\n' \
  "$manifest" -o "$tmp/server.json"
package=$(jq -ce --arg project "$project" '
  select(.name == "io.github.Eugeniouo/xournalpp-mcp" and .repository.url == $project
         and ((.remotes // []) | length) == 0)
  | .version as $version
  | [.packages[] | select(.registryType == "mcpb" and .transport.type == "stdio"
       and .identifier == ($project + "/releases/download/v" + $version
            + "/xournalpp-mcp-" + $version + "-win-x64.mcpb")
       and (.fileSha256 | test("^[a-f0-9]{64}$")))]
  | select(length == 1) | .[0]
' "$tmp/server.json")
curl -fsSL "$(jq -r '.identifier' <<< "$package")" -o "$tmp/package.mcpb"
printf '%s  %s\n' "$(jq -r '.fileSha256' <<< "$package")" "$tmp/package.mcpb" | sha256sum -c -
```
