#!/usr/bin/env bash
BASE=${BASE:-http://localhost:3000}
ID=${ID:-CERT-001}

run() { # title org method path [json]
  local title=$1 org=$2 method=$3 path=$4 data=$5 out code body
  clear
  echo "=== $title ==="
  echo
  if [ -n "$data" ]; then
    echo "\$ curl -X $method $BASE$path -H 'X-Org: $org' -H 'Content-Type: application/json' -d '$data'"
    out=$(curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "X-Org: $org" -H 'Content-Type: application/json' -d "$data")
  else
    echo "\$ curl -X $method $BASE$path -H 'X-Org: $org'"
    out=$(curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "X-Org: $org")
  fi
  code=${out##*$'\n'}
  body=${out%$'\n'*}
  echo
  echo "HTTP $code"
  if command -v jq >/dev/null; then echo "$body" | jq . 2>/dev/null || echo "$body"; else echo "$body"; fi
  echo
  read -rp "Screenshot now, then press Enter for the next scenario..." _
}

NEW="{\"id\":\"$ID\",\"etudiant\":\"Amina Benali\",\"diplome\":\"Licence en informatique\",\"mention\":\"Bien\",\"dateEmission\":\"2026-06-30\"}"
NEW2="{\"id\":\"${ID}-B\",\"etudiant\":\"Test Org2\",\"diplome\":\"Licence en informatique\",\"mention\":\"Bien\",\"dateEmission\":\"2026-06-30\"}"

run "Scenario 1 - Org1 creates $ID (expect 201)"            Org1 POST "/certificates" "$NEW"
run "Scenario 2 - Org1 reads $ID (expect 200)"              Org1 GET  "/certificates/$ID"
run "Scenario 3 - Org2 reads $ID (expect 200, same cert)"   Org2 GET  "/certificates/$ID"
run "Scenario 4a - Org1 revokes $ID (expect 200, REVOQUE)"  Org1 PUT  "/certificates/$ID/status" '{"statut":"REVOQUE"}'
run "Scenario 4b - Org2 reads $ID (expect REVOQUE)"         Org2 GET  "/certificates/$ID"
run "Scenario 5 - Org2 tries to create (expect 403)"        Org2 POST "/certificates" "$NEW2"
run "Scenario 6 - Org1 creates same ID again (expect 409)"  Org1 POST "/certificates" "$NEW"
run "Scenario 7 - unknown ID (expect 404)"                  Org1 GET  "/certificates/CERT-999"
clear
echo "All scenarios done."
