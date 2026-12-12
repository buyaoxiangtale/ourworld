#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
project_dir=$(cd -- "$script_dir/../.." && pwd -P)
cd -- "$project_dir"

image=yotrip-api:local
base_url=http://127.0.0.1:8188
source "$script_dir/compose-project.sh"

git_dir=$(git rev-parse --git-common-dir)
exec 9>"$git_dir/ourworld-release.lock"
flock -n 9 || { printf '%s\n' '已有 YoTrip 发布在执行。' >&2; exit 1; }

deploy_backend() {
    local expected_image=$1
    local expected_revision=${2:-}
    local containers running_image
    "${compose[@]}" up -d --no-build --no-deps --scale api=2 --wait --wait-timeout 150 api worker &&
        containers=$("${compose[@]}" ps -q api worker) &&
        [[ $(wc -w <<< "$containers") -eq 3 ]] &&
        running_image=$(xargs -r docker inspect --format '{{.Image}}' <<< "$containers" | sort -u) &&
        # A rebuild of the same commit can have a different image index while
        # Compose keeps the already-running containers on that exact revision.
        { [[ $running_image == "$expected_image" ]] ||
          [[ -n $expected_revision && -n $running_image && $running_image != *$'\n'* &&
             $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$running_image") == "$expected_revision" ]]; } &&
        "${compose[@]}" exec -T gateway nginx -s reload &&
        curl --fail --silent --show-error --retry 5 --retry-delay 1 --max-time 10 --output /dev/null "$base_url/api/v1/ready"
}

# Build the committed release without copying uncommitted changes or local environment files.
target=${1:-HEAD}
revision=$(git rev-parse --verify --end-of-options "$target^{commit}")
frontend_image="yotrip-frontend-release:$revision"
work_dir=$(mktemp -d --tmpdir="${TMPDIR:-$project_dir}" .backend-release.XXXXXXXX)
paused_hot_watcher=
writers_stopped=false
cleanup() {
    local failed=false
    if [[ $writers_stopped == true ]]; then
        if ! "${compose[@]}" start --wait --wait-timeout 150 api worker ||
           ! "${compose[@]}" exec -T gateway nginx -s reload; then
            printf '%s\n' '原后端恢复失败，请检查 API、worker 和网关。' >&2
            failed=true
        fi
    fi
    rm -rf -- "$work_dir"
    if [[ -n $paused_hot_watcher ]] && ! printf '%s\n' "$paused_hot_watcher" | xargs -r docker start >/dev/null; then
        printf '%s\n' '前端热部署容器恢复失败，请检查 Docker。' >&2
        failed=true
    fi
    if [[ $failed == true ]]; then exit 1; fi
}
trap cleanup EXIT
mkdir -- "$work_dir/source"
(umask 022; git archive "$revision" | tar -xf - -C "$work_dir/source")
compose=(docker compose --project-directory "$project_dir" -p "$YOTRIP_COMPOSE_PROJECT" -f "$work_dir/source/compose.yaml")

containers=$("${compose[@]}" ps -q api worker)
previous_image=
if [[ -n $containers ]]; then
    mapfile -t ids <<< "$containers"
    previous_image=$(docker inspect --format '{{.Image}}' "${ids[@]}" | sort -u)
    if [[ -z $previous_image || $previous_image == *$'\n'* ]]; then
        printf '%s\n' 'API 和 worker 未使用同一个可回滚镜像，请先检查当前部署。' >&2
        exit 1
    fi
fi
if [[ -n $previous_image ]]; then
    rollback_image="yotrip-api:rollback-${previous_image:7:12}"
    docker image tag "$previous_image" "$rollback_image"
fi

npm_build_args=()
if [[ ${YOTRIP_NPM_OFFLINE:-false} == true ]]; then
    npm_build_args+=(--build-arg NPM_CONFIG_OFFLINE=true)
fi

docker build "${npm_build_args[@]}" --target api \
    --label "org.opencontainers.image.revision=$revision" \
    --iidfile "$work_dir/image-id" "$work_dir/source" 9>&-
docker build "${npm_build_args[@]}" --target frontend-release --label "org.opencontainers.image.revision=$revision" \
    --iidfile "$work_dir/frontend-image-id" "$work_dir/source" 9>&-
candidate=$(docker image inspect --format '{{.Id}}' "$(cat -- "$work_dir/image-id")")
docker image tag "$(cat -- "$work_dir/frontend-image-id")" "$frontend_image"

hot_watcher=$(docker ps -q --filter label=com.yotrip.frontend-hot-deploy=8188)
legacy_hot_watcher=$(docker ps -q --filter label=com.ourworld.frontend-hot-deploy=8188)
if [[ -n $legacy_hot_watcher ]]; then
    # Its image contains the old workspace scope. A successful YoTrip release replaces it.
    hot_watcher=$(printf '%s\n' "$hot_watcher" "$legacy_hot_watcher" | awk 'NF' | sort -u)
fi
if [[ -n $hot_watcher ]]; then
    printf '%s\n' "$hot_watcher" | xargs -r docker stop --timeout 30 >/dev/null
    paused_hot_watcher=$hot_watcher
fi

# Keep old writers offline during a backfill, retaining the containers for recovery.
if [[ ${YOTRIP_PAUSE_WRITERS:-false} == true && -n $previous_image ]]; then
    writers_stopped=true
    "${compose[@]}" stop api worker
fi
docker image tag "$candidate" "$image"
if ! "${compose[@]}" run --rm --no-deps migrate; then
    printf '%s\n' '数据库迁移失败，保留原版 API 和 worker。' >&2
    if [[ -n $previous_image ]]; then
        docker image tag "$rollback_image" "$image"
    fi
    exit 1
fi
writers_stopped=false
if deploy_backend "$candidate" "$revision"; then
    previous_frontend=$(curl --fail --silent --max-time 5 "$base_url/frontend-version.json") || previous_frontend=
    if YOTRIP_FRONTEND_RELEASE_IMAGE="$frontend_image" "${compose[@]}" run --rm --no-deps -T frontend-release "$revision"; then
        if ! metadata=$(curl --fail --silent --show-error --retry 5 --retry-delay 1 --max-time 10 "$base_url/frontend-version.json") ||
            [[ $metadata != *\"revision\":\"$revision\"* ]]; then
            printf '%s\n' '前端发布已执行，但网关返回的版本无法确认。后端保持新版。' >&2
            exit 1
        fi
        if [[ -n $legacy_hot_watcher ]]; then
            paused_hot_watcher=$(printf '%s\n' "$paused_hot_watcher" | awk -v skip="$legacy_hot_watcher" 'BEGIN{n=split(skip,ids,"\n");for(i=1;i<=n;i++)omit[ids[i]]=1} NF&&!omit[$0]')
        fi
        printf 'YoTrip 前后端已就绪，提交 %s\n' "$revision"
        exit 0
    fi
    if [[ -z $previous_frontend ]] ||
        ! metadata=$(curl --fail --silent --max-time 5 "$base_url/frontend-version.json") ||
        [[ $metadata != "$previous_frontend" ]]; then
        printf '%s\n' '无法确认前端是否已切换，后端保持新版。' >&2
        exit 1
    fi
    printf '%s\n' '前端发布失败，原前端仍在服务。' >&2
else
    printf '%s\n' '新版后端未通过部署或就绪检查，原前端仍在服务。' >&2
fi

if [[ -n $previous_image ]]; then
    if docker image tag "$rollback_image" "$image" && deploy_backend "$previous_image"; then
        printf '已恢复 %s\n' "$rollback_image" >&2
    else
        printf '回滚未通过检查，保留镜像 %s\n' "$rollback_image" >&2
    fi
fi
exit 1
