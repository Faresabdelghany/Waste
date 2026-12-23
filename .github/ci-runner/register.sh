#!/bin/bash
# Run on the Mac once the VM is up: installs GitHub's runner in it, registers
# it on the repository under the label `waste-ci` and starts it as a service.
# Needs `gh` signed in as an administrator of the repository.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
vm="${1:-waste-ci}"
repo="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
read -r version digest < <(gh api repos/actions/runner/releases/latest \
  -q '(.tag_name | ltrimstr("v")) + " " + (.assets[] | select(.name | test("^actions-runner-linux-arm64-[0-9.]+tar.gz$")) | .digest | ltrimstr("sha256:"))')
limactl shell --workdir / "$vm" bash -c 'mkdir -p ~/runner && cat > ~/runner/before-job.sh && chmod +x ~/runner/before-job.sh' < "$here/before-job.sh"
# The registration token goes in on stdin, never on a command line.
gh api -X POST "repos/$repo/actions/runners/registration-token" -q .token |
  limactl shell --workdir / "$vm" bash -c '
    set -euo pipefail
    read -r ACTIONS_RUNNER_INPUT_TOKEN; export ACTIONS_RUNNER_INPUT_TOKEN
    cd ~/runner
    curl -fsSL -o runner.tar.gz "https://github.com/actions/runner/releases/download/v$1/actions-runner-linux-arm64-$1.tar.gz"
    echo "$2  runner.tar.gz" | sha256sum -c -
    tar -xzf runner.tar.gz && rm runner.tar.gz
    sudo ./bin/installdependencies.sh >/dev/null
    ./config.sh --unattended --replace --url "https://github.com/$3" --name "$4" --labels waste-ci
    echo "ACTIONS_RUNNER_HOOK_JOB_STARTED=$HOME/runner/before-job.sh" >> .env
    sudo ./svc.sh install "$USER"
    sudo ./svc.sh start
  ' _ "$version" "$digest" "$repo" "$vm"
