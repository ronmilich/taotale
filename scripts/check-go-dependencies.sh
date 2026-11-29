#!/bin/sh
# Run in the speech-worker build stage, where the production SDK headers are installed.
set -eu
go install golang.org/x/vuln/cmd/govulncheck@v1.10.0
go install github.com/google/go-licenses/v2@v2.0.1
GOFLAGS=-tags=azure_sdk go-licenses report --ignore taotale/backend ./cmd/...
CGO_ENABLED=0 govulncheck ./cmd/taotale ./cmd/taotale-import
govulncheck -tags=azure_sdk ./cmd/taotale-azure
