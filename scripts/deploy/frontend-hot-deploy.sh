#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
project_dir=$PWD
source "$project_dir/scripts/deploy/compose-project.sh"
name=yotrip-frontend-hot-deploy
image=yotrip-frontend-hot-deploy:local
git_dir=$(git rev-parse --git-common-dir)
exec 9>"$git_dir/ourworld-release.lock"
flock -n 9 || { printf '%s\n' '已有 YoTrip 发布在执行。' >&2; exit 1; }

case "${1:-status}" in
    status)
        docker ps -a --filter "name=^/$name$" --format '{{.Names}} {{.Status}}'
        ;;
    stop)
        docker container stop "$name"
        ;;
    start)
        if [[ $(docker inspect --format '{{.State.Running}}' "$name" 2>/dev/null || true) == true ]]; then
            printf '%s\n' '8188 前端热部署已开启。'
            exit 0
        fi
        docker volume inspect "${YOTRIP_COMPOSE_PROJECT}_frontend-releases" >/dev/null
        work_dir=$(mktemp -d --tmpdir="${TMPDIR:-$project_dir}" .hot-deploy.XXXXXXXX)
        trap 'rm -rf -- "$work_dir"' EXIT
        (umask 022; git archive HEAD | tar -xf - -C "$work_dir")
        docker build --target source -t "$image" "$work_dir"
        if docker container inspect "$name" >/dev/null 2>&1; then
            docker container rm "$name" >/dev/null
        fi
        mounts=()
        for source_path in apps/web packages/contracts packages/globe scripts/generate; do
            mounts+=(--mount "type=bind,source=$project_dir/$source_path,target=/source/$source_path,readonly")
        done
        legacy=$(docker ps -q --filter label=com.ourworld.frontend-hot-deploy=8188)
        if [[ -n $legacy ]]; then
            printf '%s\n' "$legacy" | xargs -r docker stop >/dev/null
        fi
        docker run -d --init --restart unless-stopped --name "$name" \
            --label com.yotrip.frontend-hot-deploy=8188 \
            "${mounts[@]}" \
            --mount "type=bind,source=$project_dir/scripts/deploy,target=/runner,readonly" \
            --mount "type=volume,source=${YOTRIP_COMPOSE_PROJECT}_frontend-releases,target=/srv/frontend" \
            "$image" node /runner/frontend-hot-deploy.mjs
        ;;
    *) printf 'Usage: %s [start|stop|status]\n' "$0" >&2; exit 2 ;;
esac
