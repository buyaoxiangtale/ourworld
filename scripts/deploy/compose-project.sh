#!/usr/bin/env bash
# New installs use YoTrip. Existing installations keep their Compose volumes and data namespace.
if [[ -z ${YOTRIP_COMPOSE_PROJECT:-} ]]; then
    if docker volume inspect yotrip_postgres-data >/dev/null 2>&1; then
        YOTRIP_COMPOSE_PROJECT=yotrip
    elif docker volume inspect ourworld_postgres-data >/dev/null 2>&1; then
        YOTRIP_COMPOSE_PROJECT=ourworld
    else
        YOTRIP_COMPOSE_PROJECT=yotrip
    fi
fi
export YOTRIP_COMPOSE_PROJECT
if [[ $YOTRIP_COMPOSE_PROJECT == ourworld ]]; then
    export YOTRIP_STATE_NAMESPACE=${YOTRIP_STATE_NAMESPACE:-ourworld}
fi
