#!/bin/sh
# Container entrypoint. With ATLAS_STUDIO_PUSH=1, make sure the diagram-studio clone exists on
# its volume before the server starts:
#   ATLAS_ROOT                  where the clone lives (a volume, e.g. /srv/studio/atlas)
#   ATLAS_STUDIO_CLONE_URL      e.g. http://forgejo:3000/j4qfrost/atlas-data.git (docker-internal)
#   ATLAS_STUDIO_GIT_TOKEN      Forgejo token — passed via GIT_CONFIG_* env, never stored in .git
#   ATLAS_STUDIO_BRANCH / _BASE studio branch (default studio) cut from base (default main)
# An existing clone is left alone (it may hold uncommitted studio saves); the server
# fast-forwards it after each merged studio PR.
set -eu

if [ "${ATLAS_STUDIO_PUSH:-}" = "1" ] && [ -n "${ATLAS_ROOT:-}" ]; then
  branch="${ATLAS_STUDIO_BRANCH:-studio}"
  base="${ATLAS_STUDIO_BASE:-main}"
  if [ -n "${ATLAS_STUDIO_GIT_TOKEN:-}" ]; then
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.extraHeader
    export GIT_CONFIG_VALUE_0="Authorization: token ${ATLAS_STUDIO_GIT_TOKEN}"
  fi
  if [ -d "$ATLAS_ROOT/.git" ]; then
    # the data repo can move; saves and worktrees are kept
    git -C "$ATLAS_ROOT" remote set-url origin "$ATLAS_STUDIO_CLONE_URL"
  else
    echo "[entrypoint] cloning studio checkout into $ATLAS_ROOT"
    mkdir -p "$ATLAS_ROOT"
    if git clone --quiet "$ATLAS_STUDIO_CLONE_URL" "$ATLAS_ROOT"; then
      cd "$ATLAS_ROOT"
      if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
        git checkout --quiet -B "$branch" "origin/$branch"
      else
        git checkout --quiet -B "$branch" "origin/$base"
      fi
      git config user.name "atlas studio"
      git config user.email "studio@atlas.invalid"
      cd /app
    else
      echo "[entrypoint] clone failed — the studio will report 'not a git checkout'" >&2
    fi
  fi
  unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0
fi

exec "$@"
