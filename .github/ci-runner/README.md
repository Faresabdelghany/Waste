# The CI runner

The repository is private, and GitHub's own runners are counted against a monthly allowance there. The jobs of `ci.yml` therefore run in a Linux VM on the owner's Mac. The Pilot's workflows (`pilot-database.yml`, `pilot-drift.yml`) stay on GitHub's runners: they hold the owner's database secret and use few minutes.

CI, and the release that follows it on `main`, wait while the VM is off. GitHub gives up on a job that has waited a day. The VM takes one job at a time, since the jobs use the same ports.

## Day to day

```sh
limactl start waste-ci    # after a restart of the Mac; the runner starts with it
limactl stop waste-ci
limactl shell waste-ci    # a shell inside
```

The repository variable `CI_RUNNER` chooses the runner. `gh variable set CI_RUNNER --body waste-ci` sends the jobs to the VM; `gh variable delete CI_RUNNER` sends them back to GitHub's runners, on the allowance.

## Setting it up

It needs an Apple silicon Mac, [Lima](https://lima-vm.io) 2 or later on the `PATH`, and `gh` signed in as an administrator of the repository.

```sh
limactl create --name waste-ci .github/ci-runner/lima.yaml
limactl start waste-ci
limactl stop waste-ci && limactl start waste-ci   # so a shell is in the docker group
.github/ci-runner/register.sh
gh variable set CI_RUNNER --body waste-ci
```

The VM keeps the pnpm store, Playwright's browser and Docker's images on its disk, so its jobs neither restore nor save GitHub's Actions cache: over a home connection an upload takes longer than the job.

`before-job.sh` empties the VM's Docker of containers and volumes before each job. `register.sh` copies it in, so a change to it needs that script again, after `limactl delete waste-ci` and a fresh VM.
