#!/usr/bin/env bash
# Prepares the code signing of the Windows release with Azure Artifact Signing (docs/beta.md, step 5). The Release
# workflow and scripts/release/windows.sh call it before the build, on Windows (Git Bash):
#
#   scripts/release/windows-signing.sh FOLDER
#
# It puts Microsoft's signing client in FOLDER, and writes FOLDER/config.json, to pass to `tauri build --config`: its
# bundle.windows.signCommand signs the app, ffmpeg.exe, the uninstaller and the installer. Without any of the variables
# below, it writes no config.json, and the release is not signed. With only some of them, it fails.
#
#   AZURE_SIGNING_ENDPOINT   such as https://eus.codesigning.azure.net (the region of the account)
#   AZURE_SIGNING_ACCOUNT    name of the Artifact Signing account
#   AZURE_SIGNING_PROFILE    name of its certificate profile
#   AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET
#                            the app registration that may sign. The client reads them from the environment: they are
#                            never written to a file. On a PC, `az login` can replace them.
set -euo pipefail

die() { echo "error: $*" >&2; [ "${GITHUB_ACTIONS:-}" != true ] || echo "::error::$*"; exit 1; }

# https://www.nuget.org/packages/Microsoft.ArtifactSigning.Client
CLIENT=1.0.151
CLIENT_SHA256=35375a4bc4e1102da729fc3d8d9925f774c3baae6b8b7ff6398d948ca9ab0d8a
DOTNET=10 # the .NET runtime this client needs

folder=${1:?usage: windows-signing.sh FOLDER}

names=(AZURE_SIGNING_ENDPOINT AZURE_SIGNING_ACCOUNT AZURE_SIGNING_PROFILE)
[ "${GITHUB_ACTIONS:-}" != true ] || names+=(AZURE_TENANT_ID AZURE_CLIENT_ID AZURE_CLIENT_SECRET)
missing=()
for name in "${names[@]}"; do [ -n "${!name:-}" ] || missing+=("$name"); done
[ "${#missing[@]}" != "${#names[@]}" ] || exit 0
[ "${#missing[@]}" = 0 ] || die "Windows signing is only half set up, missing: ${missing[*]} (docs/beta.md, step 5)"

# The newest signtool of the Windows SDK, or the one Tauri is told to use
signtool=${TAURI_WINDOWS_SIGNTOOL_PATH:-$(printf '%s\n' "/c/Program Files (x86)/Windows Kits/10/bin"/10.*/x64/signtool.exe | sort -V | tail -1)}
[ -f "$signtool" ] || die "signtool.exe is missing: install the Windows SDK"
dotnet --list-runtimes | grep "^Microsoft\.NETCore\.App $DOTNET\." >/dev/null || die "the .NET $DOTNET runtime (x64) is missing"

folder=$(cygpath -au "$folder") # the workflow gives a Windows path
rm -rf "$folder" && mkdir -p "$folder"
curl -fsSL --retry 3 -o "$folder/client.zip" \
  "https://api.nuget.org/v3-flatcontainer/microsoft.artifactsigning.client/$CLIENT/microsoft.artifactsigning.client.$CLIENT.nupkg"
echo "$CLIENT_SHA256 *$folder/client.zip" | sha256sum -c - >/dev/null || die "the signing client $CLIENT is not the expected file"
unzip -q "$folder/client.zip" 'bin/x64/*' -d "$folder/client"

# Whole Windows paths, one argument each: Tauri signs the uninstaller from another folder, and paths have spaces.
# The certificates last three days: without the time stamp (/tr), the signatures would end with them.
node - "$(cygpath -aw "$folder")" "$(cygpath -aw "$signtool")" <<'JS'
const { writeFileSync } = require("fs");
const { join } = require("path");
const [folder, signtool] = process.argv.slice(2);
const save = (name, value) => writeFileSync(join(folder, name), JSON.stringify(value, null, 2));
const { AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT, AZURE_SIGNING_PROFILE } = process.env;
save("metadata.json", {
  Endpoint: AZURE_SIGNING_ENDPOINT,
  CodeSigningAccountName: AZURE_SIGNING_ACCOUNT,
  CertificateProfileName: AZURE_SIGNING_PROFILE,
  // leaves the AZURE_* variables and `az login`: the others are slow to fail, or open a window
  ExcludeCredentials: [
    "ManagedIdentityCredential", "WorkloadIdentityCredential", "SharedTokenCacheCredential", "VisualStudioCredential",
    "VisualStudioCodeCredential", "AzurePowerShellCredential", "AzureDeveloperCliCredential", "InteractiveBrowserCredential",
  ],
});
const dlib = join(folder, "client", "bin", "x64", "Azure.CodeSigning.Dlib.dll");
const args = ["sign", "/fd", "SHA256", "/tr", "http://timestamp.acs.microsoft.com", "/td", "SHA256",
  "/dlib", dlib, "/dmdf", join(folder, "metadata.json"), "%1"];
save("config.json", { bundle: { windows: { signCommand: { cmd: signtool, args } } } });
JS
echo "Windows signing: on, with the certificate profile $AZURE_SIGNING_PROFILE of $AZURE_SIGNING_ACCOUNT"
