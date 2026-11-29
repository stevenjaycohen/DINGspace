#!/bin/bash

# Deskspace already has a distinct UUID; never replace Ubuntu's DING.
exec "$(dirname -- "$0")/local_install.sh" "$@"

